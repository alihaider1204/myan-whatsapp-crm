import { Module } from '@nestjs/common'
import { ServiceController } from './service.controller'
import { ServiceModuleService } from './service.service'

@Module({
  controllers: [ServiceController],
  providers: [ServiceModuleService],
  exports: [ServiceModuleService],
})
export class ServiceModule {}
