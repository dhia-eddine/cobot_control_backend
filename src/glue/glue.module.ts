import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlueController } from './glue.controller';
import { GlueRefill } from './glue-refill.entity';
import { GlueService } from './glue.service';
import { GlueTank } from './glue-tank.entity';

@Module({
  imports: [TypeOrmModule.forFeature([GlueTank, GlueRefill])],
  controllers: [GlueController],
  providers: [GlueService],
})
export class GlueModule {}
