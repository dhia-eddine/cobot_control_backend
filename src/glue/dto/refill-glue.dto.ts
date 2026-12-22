import { IsNumber, IsPositive, Max } from 'class-validator';

export class RefillGlueDto {
  /** Litres added to the tank. */
  @IsNumber()
  @IsPositive()
  @Max(1000)
  amount: number;
}
