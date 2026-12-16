import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { CrmService } from './crm.service'
import { IncomingLeadsService } from './incoming-leads.service'
import { CommissionsService } from './commissions.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { AllowApiKey } from '../../common/decorators/allow-api-key.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'

@ApiTags('CRM')
@ApiBearerAuth()
@Controller('crm')
export class CrmController {
  constructor(
    private crm: CrmService,
    private incoming: IncomingLeadsService,
    private commissions: CommissionsService,
  ) {}

  @Get('leads') listLeads(@OrgId() o: string, @Query() q: any, @CurrentUser() u: any) { return this.crm.listLeads(o, q, agentScopeUserId(u)) }
  @Get('leads/:id') findLead(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: any) { return this.crm.findLead(o, id, agentScopeUserId(u)) }
  @Post('leads') @AllowApiKey() createLead(@OrgId() o: string, @Body() b: any, @CurrentUser() u: any) { return this.crm.createLead(o, b, agentScopeUserId(u)) }
  @Patch('leads/:id') updateLead(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string, @Body() b: any, @CurrentUser() u: any) { return this.crm.updateLead(o, id, b, agentScopeUserId(u)) }
  @Delete('leads/:id') @Roles('MANAGER') deleteLead(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string) { return this.crm.deleteLead(o, id) }

  @Get('deals') listDeals(@OrgId() o: string, @Query() q: any, @CurrentUser() u: any) { return this.crm.listDeals(o, q, agentScopeUserId(u)) }
  @Post('deals') createDeal(@OrgId() o: string, @Body() b: any, @CurrentUser() u: any) { return this.crm.createDeal(o, b, agentScopeUserId(u)) }
  @Patch('deals/:id') updateDeal(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string, @Body() b: any, @CurrentUser() u: any) { return this.crm.updateDeal(o, id, b, agentScopeUserId(u)) }
  @Delete('deals/:id') @Roles('MANAGER') deleteDeal(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string) { return this.crm.deleteDeal(o, id) }

  @Get('tasks') listTasks(@OrgId() o: string, @Query() q: any, @CurrentUser() u: any) { return this.crm.listTasks(o, q, u.id, agentScopeUserId(u)) }
  @Post('tasks') createTask(@OrgId() o: string, @Body() b: any, @CurrentUser() u: any) { return this.crm.createTask(o, b, u.id || undefined, agentScopeUserId(u)) }
  @Patch('tasks/:id') updateTask(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string, @Body() b: any, @CurrentUser() u: any) { return this.crm.updateTask(o, id, b, agentScopeUserId(u), u.id || undefined) }
  @Delete('tasks/:id') @Roles('MANAGER') deleteTask(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string) { return this.crm.deleteTask(o, id) }

  // ── Incoming Leads AI Triage Queue ────────────
  @Get('incoming-leads') listIncoming(@OrgId() o: string, @Query() q: any) { return this.incoming.list(o, q) }
  @Post('incoming-leads') @AllowApiKey() ingestIncoming(@OrgId() o: string, @Body() b: any, @CurrentUser() u: any) { return this.incoming.ingest(o, b, u?.id) }
  @Post('incoming-leads/:id/approve') approveIncoming(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string, @Body() b: any, @CurrentUser() u: any) { return this.incoming.approve(o, id, u?.id, b) }
  @Post('incoming-leads/:id/reject') rejectIncoming(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string, @Body() b: any, @CurrentUser() u: any) { return this.incoming.reject(o, id, u?.id, !!b?.asSpam) }
  @Delete('incoming-leads/:id') @Roles('MANAGER') deleteIncoming(@OrgId() o: string, @Param('id', ParseUUIDPipe) id: string) { return this.incoming.delete(o, id) }

  // ── Monthly Sales Targets ─────────────────────
  @Get('sales-targets') listSalesTargets(@OrgId() o: string, @Query('month') month: string, @CurrentUser() u: any) { return this.crm.listSalesTargets(o, month, agentScopeUserId(u)) }
  @Post('sales-targets') @Roles('MANAGER') upsertSalesTarget(@OrgId() o: string, @Body() b: any) { return this.crm.upsertSalesTarget(o, b) }

  // ── Salesman Commissions & Payout Tracker ─────
  @Get('commissions')
  getCommissions(@OrgId() o: string, @CurrentUser() u: any, @Query('month') month?: string) {
    return this.commissions.getMonthlySummary(o, u, month)
  }

  @Post('commissions/rules')
  @Roles('ADMIN')
  upsertCommissionRule(@OrgId() o: string, @Body() b: any) {
    return this.commissions.upsertRule(o, b)
  }

  @Post('commissions/payouts')
  @Roles('ADMIN')
  upsertCommissionPayout(@OrgId() o: string, @CurrentUser() u: any, @Body() b: any) {
    return this.commissions.upsertPayout(o, u, b)
  }
}
