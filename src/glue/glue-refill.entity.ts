import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Cobot } from '../cobots/cobot.entity';

/** History of refills and level corrections. Volumes are litres. */
@Entity()
export class GlueRefill {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Cobot, { onDelete: 'CASCADE' })
  cobot: Cobot;

  @Column()
  cobotReference: string;

  @Column()
  color: string;

  /** 'refill' = glue was added, 'correction' = the user entered the measured level. */
  @Column()
  kind: 'refill' | 'correction';

  /** Change of the level; can be negative for corrections. */
  @Column('float')
  amount: number;

  @Column('float')
  levelAfter: number;

  @Column('timestamptz')
  createdAt: Date;
}
