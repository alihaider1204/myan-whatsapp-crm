import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import { Prisma } from '@prisma/client'

/**
 * Converts Prisma and unexpected errors into clean HTTP responses instead of leaking 500s
 * with database internals.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter')

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') return
    const ctx = host.switchToHttp()
    const res = ctx.getResponse()
    const req = ctx.getRequest()
    if (res.headersSent) return

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR
    let message: string | string[] = 'Something went wrong. Please try again.'

    if (exception instanceof HttpException) {
      status = exception.getStatus()
      const body = exception.getResponse() as any
      message = typeof body === 'string' ? body : body?.message ?? exception.message
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': {
          status = HttpStatus.CONFLICT
          const target = exception.meta?.target as string[] | string | undefined
          const fields = Array.isArray(target) ? target.filter(t => t !== 'orgId').join(', ') : target || 'value'
          message = `A record with this ${fields} already exists`
          break
        }
        case 'P2025':
          status = HttpStatus.NOT_FOUND
          message = 'Record not found'
          break
        case 'P2003':
          status = HttpStatus.CONFLICT
          message = 'This record is still referenced by other data'
          break
        case 'P2000':
          status = HttpStatus.BAD_REQUEST
          message = 'A value is too long'
          break
        default:
          this.logger.error(`Prisma ${exception.code}: ${exception.message}`)
      }
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      status = HttpStatus.BAD_REQUEST
      message = 'Invalid request data'
      this.logger.warn(`Validation error on ${req?.method} ${req?.url}: ${exception.message.split('\n').slice(-1)[0]}`)
    } else {
      const err = exception as Error
      this.logger.error(`${req?.method} ${req?.url} failed: ${err?.message}`, err?.stack)
    }

    res.status(status).json({
      statusCode: status,
      message,
      error: HttpStatus[status] ?? 'Error',
      path: req?.url,
      timestamp: new Date().toISOString(),
    })
  }
}
