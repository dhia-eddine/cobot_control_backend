import { Entity, PrimaryGeneratedColumn, Column, ManyToOne } from 'typeorm';
import { Cobot } from '../cobots/cobot.entity';

@Entity()
export class Trajectory {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column('jsonb')
  configuration: {
    x: number;
    y: number;
    z: number;
    roll: number;
    pitch: number;
    yaw: number;
  }[];

  /** Paint job (part, spray gun, strokes, gun on/off per waypoint); null for plain moves. */
  @Column('jsonb', { nullable: true })
  paint: Record<string, unknown> | null;

  /** Set by the service on every save; null for trajectories saved before this existed. */
  @Column('timestamptz', { nullable: true })
  updatedAt: Date | null;

  @ManyToOne(() => Cobot, (cobot) => cobot.trajectories, {
    onDelete: 'CASCADE',
  })
  cobot: Cobot;
}
