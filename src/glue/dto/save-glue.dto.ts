import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Edits a glue. Its colour cannot change: jobs and trajectories refer to it. */
export class UpdateGlueDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name: string;

  /** Size of the tank, in litres. */
  @IsNumber()
  @Min(0.01)
  @Max(1000)
  capacity: number;

  /** Level measured in the tank, in litres. */
  @IsNumber()
  @Min(0)
  @Max(1000)
  level: number;
}

export class CreateGlueDto extends UpdateGlueDto {
  @Matches(/^#[0-9a-f]{6}$/i, {
    message: 'color must be a hex colour such as #9333ea',
  })
  color: string;
}
