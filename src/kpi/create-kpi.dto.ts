export class CreateKpiDto {
  startDate: Date;
  endDate: Date;
  sprayingTime?: number;
  quantityGlueUsed?: number;
  glueColor?: string;
}
