import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { AutomationService } from './automation.service'
import { AutomationEngineService } from './automation-engine.service'
import { AutomationSweeperService } from './automation-sweeper.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { CONDITION_FIELDS, VARIABLE_FIELDS } from './conditions.util'
import { parsePreviewEvent } from './automation-context'

@ApiTags('Automations')
@ApiBearerAuth()
@Controller('automations')
export class AutomationController {
  constructor(
    private automation: AutomationService,
    private engine: AutomationEngineService,
    private sweeper: AutomationSweeperService,
  ) {}

  @Get('fields')
  fields() { return { fields: CONDITION_FIELDS, variables: VARIABLE_FIELDS } }

  @Get('playbooks')
  playbooks() { return this.automation.listPlaybooks() }

  @Post('playbooks/:playbookId/install')
  @Roles('MANAGER')
  installPlaybook(
    @OrgId() orgId: string,
    @Param('playbookId') playbookId: string,
    @CurrentUser() user: any,
    @Body() body: { autoActivate?: boolean },
  ) {
    return this.automation.installPlaybook(orgId, playbookId, user?.id, body?.autoActivate !== false)
  }

  @Post('run-sweeps')
  @Roles('MANAGER')
  runSweeps(@OrgId() orgId: string) {
    return this.sweeper.runOrgSweeps(orgId)
  }

  @Post('preview')
  @Roles('MANAGER')
  preview(@OrgId() orgId: string, @Body() body: any) {
    return this.engine.preview(parsePreviewEvent(orgId, body?.event) as any, this.automation.parseTriggers(body?.triggers), body?.conditions)
  }

  @Get('runs')
  @Roles('MANAGER')
  runs(@OrgId() orgId: string, @Query() q: any) { return this.engine.listRuns(orgId, q) }

  @Post('runs/:id/retry')
  @Roles('MANAGER')
  retry(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.engine.controlRun(orgId, id, true) }

  @Post('runs/:id/cancel')
  @Roles('MANAGER')
  cancel(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.engine.controlRun(orgId, id, false) }

  @Get()
  list(@OrgId() orgId: string, @Query() q: any) {
    return this.automation.list(orgId, q)
  }

  @Get(':id')
  findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.automation.findOne(orgId, id)
  }

  @Post()
  @Roles('MANAGER')
  create(@OrgId() orgId: string, @Body() body: any) {
    return this.automation.create(orgId, body)
  }

  @Patch(':id')
  @Roles('MANAGER')
  update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.automation.update(orgId, id, body)
  }

  @Post(':id/toggle')
  @Roles('MANAGER')
  toggle(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { isActive: boolean }) {
    return this.automation.toggle(orgId, id, body?.isActive)
  }

  @Post(':id/publish') @Roles('MANAGER') publish(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) { return this.automation.publish(orgId, id, body?.expectedRevision, user.id) }
  @Post(':id/test') @Roles('MANAGER') async test(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    const selected = await this.automation.simulationDefinition(orgId, id, body?.versionId)
    return { ...await this.engine.simulate(parsePreviewEvent(orgId, body?.event) as any, selected.definition, body?.waitOutcomes), definition: selected.source }
  }
  @Get(':id/versions') @Roles('MANAGER') versions(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Query() q: any) { return this.automation.versions(orgId, id, q) }
  @Get(':id/versions/:versionId') @Roles('MANAGER') version(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Param('versionId', ParseUUIDPipe) versionId: string) { return this.automation.version(orgId, id, versionId) }
  @Post(':id/versions/:versionId/rollback') @Roles('MANAGER') rollback(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Param('versionId', ParseUUIDPipe) versionId: string, @Body() body: any, @CurrentUser() user: any) { return this.automation.rollback(orgId, id, versionId, body?.expectedRevision, user.id) }

  @Delete(':id')
  @Roles('MANAGER')
  delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.automation.delete(orgId, id)
  }
}
