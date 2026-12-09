import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Res, ParseUUIDPipe, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Response } from 'express'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { RecruitmentService } from './recruitment.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Recruitment & Hiring')
@ApiBearerAuth()
@Controller('recruitment')
export class RecruitmentController {
  constructor(private recruitment: RecruitmentService) {}

  @Get('stats')
  stats(@OrgId() orgId: string) {
    return this.recruitment.getStats(orgId)
  }

  @Get('jobs')
  listJobs(@OrgId() orgId: string, @Query('status') status?: string, @Query('search') search?: string) {
    return this.recruitment.listJobs(orgId, { status, search })
  }

  @Post('jobs')
  @Roles('MANAGER')
  createJob(@OrgId() orgId: string, @Body() body: any) {
    return this.recruitment.createJob(orgId, body)
  }

  @Patch('jobs/:id')
  @Roles('MANAGER')
  updateJob(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.recruitment.updateJob(orgId, id, body)
  }

  @Delete('jobs/:id')
  @Roles('ADMIN')
  deleteJob(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.recruitment.deleteJob(orgId, id)
  }

  @Get('candidates')
  listCandidates(
    @OrgId() orgId: string,
    @Query('jobId') jobId?: string,
    @Query('stage') stage?: string,
    @Query('search') search?: string,
    @Query('minScore') minScore?: string,
  ) {
    return this.recruitment.listCandidates(orgId, { jobId, stage, search, minScore })
  }

  @Post('candidates')
  @Roles('MANAGER')
  @UseInterceptors(FileInterceptor('file'))
  createCandidate(@OrgId() orgId: string, @Body() body: any, @UploadedFile() file?: Express.Multer.File) {
    return this.recruitment.createCandidate(orgId, body, file)
  }

  @Patch('candidates/:id')
  @Roles('MANAGER')
  @UseInterceptors(FileInterceptor('file'))
  updateCandidate(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.recruitment.updateCandidate(orgId, id, body, file)
  }

  @Delete('candidates/:id')
  @Roles('MANAGER')
  deleteCandidate(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.recruitment.deleteCandidate(orgId, id)
  }

  @Get('candidates/:id/cv')
  async downloadCv(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const file = await this.recruitment.downloadCv(orgId, id)
    res.set({
      'Content-Type': file.mimeType,
      'Content-Disposition': `inline; filename="${file.fileName}"`,
      'Cache-Control': 'private, max-age=3600',
    })
    res.send(file.data)
  }

  @Post('candidates/:id/screen')
  @Roles('MANAGER')
  screenCandidate(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body?: { autoAdvance?: boolean }) {
    return this.recruitment.screenCandidate(orgId, id, body)
  }
}
