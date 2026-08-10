import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { EmailTemplatesController } from './email.templates.controller';

@Module({
  controllers: [EmailTemplatesController],
  providers: [EmailService],
  exports: [EmailService],
})
export class EmailModule {}
