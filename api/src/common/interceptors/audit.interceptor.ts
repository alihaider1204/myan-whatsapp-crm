import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common'
import { Observable, catchError, finalize, throwError } from 'rxjs'
import { PrismaService } from '../../prisma/prisma.service'
import { isReadOnlyWorkflowRequest } from '../utils/workflow-preview.util'

const SKIP_PATHS = ['/api/v1/webhooks', '/api/v1/notifications', '/api/v1/auth/refresh', '/api/v1/orgs/me/presence']
const AUDITED_GET_PATHS = ['/api/v1/contacts/export/csv', '/api/v1/analytics/report']

/** Records every successful write request (POST/PATCH/PUT/DELETE) and sensitive data exports. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') return next.handle()
    const req = context.switchToHttp().getRequest()
    const res = context.switchToHttp().getResponse?.()
    const path: string = req.originalUrl || req.url || ''
    const isRulePreview = isReadOnlyWorkflowRequest(req.method, path)
    const isAuditedExport = req.method === 'GET' && AUDITED_GET_PATHS.some(p => path.startsWith(p))
    const shouldAudit =
      !isRulePreview &&
      (isAuditedExport || (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !SKIP_PATHS.some(p => path.startsWith(p))))

    let failed = false
    return next.handle().pipe(
      catchError(err => {
        failed = true
        return throwError(() => err)
      }),
      finalize(() => {
        const user = req.user
        const status = typeof res?.statusCode === 'number' ? res.statusCode : 200
        if (failed || status >= 400 || !shouldAudit || !user?.orgId) return
        this.prisma.auditLog
          .create({
            data: {
              orgId: user.orgId,
              userId: user.id || null,
              action: req.method,
              entity: req.route?.path || path.split('?')[0],
              entityId: req.params?.id || null,
              changes: user.isApiKey ? { apiKeyId: user.apiKeyId } : undefined,
              ip: req.ip,
              userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
            },
          })
          .catch(() => undefined)
      }),
    )
  }
}
