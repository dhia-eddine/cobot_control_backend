import {
  Column,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Cobot } from '../cobots/cobot.entity';

/**
 * A glue the user created, with its tank. The colour identifies it (jobs record the colour), so it is
 * unique per cobot and cannot change. The current level is not stored: it is `level` minus
 * the glue used by the jobs (KPI rows) recorded after `afterKpiId`. All volumes are litres.
 */
@Entity()
@Unique(['cobotReference', 'color'])
export class GlueTank {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Cobot, { onDelete: 'CASCADE' })
  cobot: Cobot;

  @Column()
  cobotReference: string;

  @Column()
  color: string;

  /** Null only for tanks from before glues had names; filled in by the service. */
  @Column({ type: 'varchar', nullable: true })
  name: string | null;

  @Column('float')
  capacity: number;

  /** Level at the last refill or correction. */
  @Column('float')
  level: number;

  /** Last job already included in `level`. */
  @Column('int')
  afterKpiId: number;

  /** Last refill or correction; null until the tank is filled for the first time. */
  @Column('timestamptz', { nullable: true })
  updatedAt: Date | null;

  /** Deleted glues are kept, so that old jobs still show their name. */
  @Column('timestamptz', { nullable: true })
  deletedAt: Date | null;
}
