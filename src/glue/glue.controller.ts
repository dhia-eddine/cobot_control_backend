import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RefillGlueDto } from './dto/refill-glue.dto';
import { CreateGlueDto, UpdateGlueDto } from './dto/save-glue.dto';
import { GlueService } from './glue.service';

/** Glues of a cobot. `:color` is the hex colour without the "#". Changes answer with the new overview. */
@UseGuards(AuthGuard)
@Controller('cobots/:reference/glue')
export class GlueController {
  constructor(private readonly glue: GlueService) {}

  @Get()
  overview(@Param('reference') reference: string) {
    return this.glue.overview(reference);
  }

  @Post()
  create(@Param('reference') reference: string, @Body() dto: CreateGlueDto) {
    return this.glue.create(reference, dto);
  }

  @Get(':color')
  detail(@Param('reference') reference: string, @Param('color') color: string) {
    return this.glue.detail(reference, color);
  }

  @Put(':color')
  update(
    @Param('reference') reference: string,
    @Param('color') color: string,
    @Body() dto: UpdateGlueDto,
  ) {
    return this.glue.update(reference, color, dto);
  }

  @Delete(':color')
  remove(@Param('reference') reference: string, @Param('color') color: string) {
    return this.glue.remove(reference, color);
  }

  @Post(':color/refill')
  refill(
    @Param('reference') reference: string,
    @Param('color') color: string,
    @Body() dto: RefillGlueDto,
  ) {
    return this.glue.refill(reference, color, dto.amount);
  }
}
