import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { Cobot } from '../cobots/cobot.entity';
import { Kpi } from '../kpi/kpi.entity';
import { CreateGlueDto, UpdateGlueDto } from './dto/save-glue.dto';
import { DEFAULT_CAPACITY, STARTER_GLUES } from './glue-colors';
import { GlueRefill } from './glue-refill.entity';
import { GlueTank } from './glue-tank.entity';

const EPS = 1e-6; // litres; absorbs rounding from the mL shown on screen
const DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class GlueService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** Every glue with its level, the glue no tank could be charged for, and the latest refills. */
  async overview(reference: string) {
    await this.assertCobot(reference);
    await this.addStarters(reference);
    const m = this.db.manager;
    const all = await m.find(GlueTank, {
      where: { cobotReference: reference },
      order: { id: 'ASC' },
    });
    const active = all.filter((t) => !t.deletedAt);
    const tanks = await Promise.all(active.map((t) => this.describe(m, t)));
    // Jobs run by a bridge that does not report the colour cannot be taken off a tank
    const filled = active.filter((t) => t.updatedAt);
    const since = Math.max(...filled.map((t) => t.afterKpiId));
    const unrecorded = filled.length
      ? (await this.usage(m, reference, null, since)).used
      : 0;
    const history = await m.find(GlueRefill, {
      where: { cobotReference: reference },
      order: { id: 'DESC' },
      take: 50,
    });
    return {
      tanks,
      /** Names by colour, deleted glues included, to label old jobs. */
      names: all.map((t) => ({ color: t.color, name: t.name })),
      unrecorded,
      history,
    };
  }

  /** One glue with its refills, its jobs of the last 30 days and its use since the beginning. */
  async detail(reference: string, rawColor: string) {
    const m = this.db.manager;
    const tank = await this.findActive(m, reference, rawColor);
    const total = await this.usage(m, reference, tank.color, 0);
    const jobsOfColor = m
      .createQueryBuilder(Kpi, 'k')
      .where('k.cobotReference = :reference AND LOWER(k.glueColor) = :color', {
        reference,
        color: tank.color,
      })
      .orderBy('k.startDate', 'DESC');
    const [jobs, last, history] = await Promise.all([
      jobsOfColor
        .clone()
        .andWhere('k.startDate >= :from', {
          from: new Date(Date.now() - 31 * DAY),
        })
        .getMany(),
      jobsOfColor.clone().getOne(),
      m.find(GlueRefill, {
        where: { cobotReference: reference, color: tank.color },
        order: { id: 'DESC' },
        take: 50,
      }),
    ]);
    return {
      tank: await this.describe(m, tank),
      totalUsed: total.used,
      totalJobs: total.jobs,
      lastUsedAt: last?.endDate ?? null,
      jobs,
      history,
    };
  }

  async create(
    reference: string,
    { color: rawColor, capacity, level, ...dto }: CreateGlueDto,
  ) {
    const name = dto.name.trim();
    const color = rawColor.toLowerCase();
    this.assertFits(level, capacity);
    await this.assertCobot(reference);
    await this.db.transaction(async (m) => {
      await this.lockCobot(m, reference);
      await this.assertNameFree(m, reference, name);
      const old = await m.findOneBy(GlueTank, {
        cobotReference: reference,
        color,
      });
      if (old && !old.deletedAt)
        throw new ConflictException(`${old.name} already has this colour`);
      const now = new Date();
      await m.save(GlueTank, {
        ...old,
        cobotReference: reference,
        color,
        name,
        capacity,
        level,
        afterKpiId: await this.lastKpiId(m, reference),
        updatedAt: level > 0 ? now : null,
        deletedAt: null,
      });
      if (level > 0)
        await this.log(m, reference, color, 'refill', level, level, now);
    });
    return this.overview(reference);
  }

  async update(
    reference: string,
    rawColor: string,
    { capacity, level, ...dto }: UpdateGlueDto,
  ) {
    const name = dto.name.trim();
    this.assertFits(level, capacity);
    await this.change(reference, rawColor, async (m, tank, remaining) => {
      await this.assertNameFree(m, reference, name, tank.color);
      tank.name = name;
      tank.capacity = capacity;
      // Screens round down to 0.1 mL: a smaller difference is the same level, not a correction
      if (Math.abs(level - remaining) < 1e-4 + EPS)
        return void (tank.level = Math.min(remaining, capacity));
      tank.level = Math.min(level, capacity);
      return 'correction';
    });
    return this.overview(reference);
  }

  async refill(reference: string, rawColor: string, amount: number) {
    await this.change(reference, rawColor, (_m, tank, remaining) => {
      const room = tank.capacity - remaining;
      if (amount > room + EPS) {
        throw new BadRequestException(
          `Only ${(Math.max(0, room) * 1000).toFixed(1)} mL fits in this tank`,
        );
      }
      tank.level = Math.min(tank.capacity, remaining + amount);
      return 'refill';
    });
    return this.overview(reference);
  }

  async remove(reference: string, rawColor: string) {
    const tank = await this.findActive(this.db.manager, reference, rawColor);
    await this.db.manager.update(GlueTank, tank.id, { deletedAt: new Date() });
    return this.overview(reference);
  }

  /**
   * Applies `edit` to the glue with its row locked, so that two refills at once both count.
   * `edit` returns what to write in the history, if anything.
   */
  private async change(
    reference: string,
    rawColor: string,
    edit: (
      m: EntityManager,
      tank: GlueTank,
      remaining: number,
    ) => GlueRefill['kind'] | void | Promise<GlueRefill['kind'] | void>,
  ) {
    await this.db.transaction(async (m) => {
      await this.lockCobot(m, reference);
      const tank = await this.findActive(m, reference, rawColor);
      // Read the last job first: one that finishes after this still counts against the new level
      const afterKpiId = await this.lastKpiId(m, reference);
      const { used } = await this.usage(
        m,
        reference,
        tank.color,
        tank.afterKpiId,
        afterKpiId,
      );
      const remaining = Math.max(0, tank.level - used);
      const kind = await edit(m, tank, remaining);
      if (kind) {
        tank.afterKpiId = afterKpiId;
        tank.updatedAt = new Date();
        await this.log(
          m,
          reference,
          tank.color,
          kind,
          tank.level - remaining,
          tank.level,
          tank.updatedAt,
        );
      } else {
        // Only the name or the size changed: keep counting from the same refill
        tank.level += used;
      }
      await m.save(tank);
    });
  }

  private async describe(m: EntityManager, tank: GlueTank) {
    const { used, jobs } = await this.usage(
      m,
      tank.cobotReference,
      tank.color,
      tank.afterKpiId,
    );
    return {
      color: tank.color,
      name: tank.name,
      configured: !!tank.updatedAt,
      capacity: tank.capacity,
      remaining: Math.max(0, tank.level - used),
      used,
      jobs,
      updatedAt: tank.updatedAt,
    };
  }

  /** Runs once per cobot: afterwards every glue has a name, and deleted ones stay deleted. */
  private async addStarters(reference: string) {
    const repo = this.db.getRepository(GlueTank);
    const [count, unnamed] = await Promise.all([
      repo.countBy({ cobotReference: reference }),
      repo.countBy({ cobotReference: reference, name: IsNull() }),
    ]);
    if (count > 0 && unnamed === 0) return;
    await this.db.transaction(async (m) => {
      await this.lockCobot(m, reference);
      const afterKpiId = await this.lastKpiId(m, reference);
      await m
        .createQueryBuilder()
        .insert()
        .into(GlueTank)
        .values(
          STARTER_GLUES.map((g) => ({
            ...g,
            cobotReference: reference,
            capacity: DEFAULT_CAPACITY,
            level: 0,
            afterKpiId,
            updatedAt: null,
            deletedAt: null,
          })),
        )
        .orIgnore()
        .execute();
      for (const { color, name } of STARTER_GLUES) {
        await m.update(
          GlueTank,
          { cobotReference: reference, color, name: IsNull() },
          { name },
        );
      }
    });
  }

  private log(
    m: EntityManager,
    cobotReference: string,
    color: string,
    kind: GlueRefill['kind'],
    amount: number,
    levelAfter: number,
    createdAt: Date,
  ) {
    return m.insert(GlueRefill, {
      cobotReference,
      color,
      kind,
      amount,
      levelAfter,
      createdAt,
    });
  }

  /** Glue used by the jobs after `after` (up to `until`). `color` null = jobs without a recorded colour. */
  private async usage(
    m: EntityManager,
    reference: string,
    color: string | null,
    after: number,
    until?: number,
  ) {
    const q = m
      .createQueryBuilder(Kpi, 'k')
      .select('COALESCE(SUM(k.quantityGlueUsed), 0)', 'used')
      .addSelect('COUNT(*)', 'jobs')
      .where(
        'k.cobotReference = :reference AND k.id > :after AND k.quantityGlueUsed > 0',
        { reference, after },
      );
    if (color) q.andWhere('LOWER(k.glueColor) = :color', { color });
    else q.andWhere('k.glueColor IS NULL');
    if (until !== undefined) q.andWhere('k.id <= :until', { until });
    const row = await q.getRawOne<{ used: string; jobs: string }>();
    return { used: Number(row?.used ?? 0), jobs: Number(row?.jobs ?? 0) };
  }

  private async lastKpiId(
    m: EntityManager,
    reference: string,
  ): Promise<number> {
    return (await m.maximum(Kpi, 'id', { cobotReference: reference })) ?? 0;
  }

  /** Makes changes to the glues of one cobot wait for each other. */
  private async lockCobot(m: EntityManager, reference: string) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `glue:${reference}`,
    ]);
  }

  private async findActive(
    m: EntityManager,
    reference: string,
    rawColor: string,
  ): Promise<GlueTank> {
    const tank = await m.findOneBy(GlueTank, {
      cobotReference: reference,
      color: `#${rawColor}`.toLowerCase(),
      deletedAt: IsNull(),
    });
    if (!tank) throw new NotFoundException('This glue no longer exists');
    return tank;
  }

  private async assertNameFree(
    m: EntityManager,
    reference: string,
    name: string,
    except?: string,
  ) {
    const others = await m.findBy(GlueTank, {
      cobotReference: reference,
      deletedAt: IsNull(),
    });
    if (
      others.some(
        (t) =>
          t.color !== except && t.name?.toLowerCase() === name.toLowerCase(),
      )
    ) {
      throw new ConflictException(`There is already a glue called ${name}`);
    }
  }

  private assertFits(level: number, capacity: number) {
    if (level > capacity + EPS)
      throw new BadRequestException(
        'The level cannot be more than the size of the tank',
      );
  }

  private async assertCobot(reference: string) {
    if (!(await this.db.getRepository(Cobot).existsBy({ reference }))) {
      throw new NotFoundException(
        `Cobot with reference ${reference} not found`,
      );
    }
  }
}
