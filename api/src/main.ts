import { NestFactory } from '@nestjs/core'
import { ValidationPipe, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { NestExpressApplication } from '@nestjs/platform-express'
import * as cookieParser from 'cookie-parser'
import * as compression from 'compression'
import helmet from 'helmet'
import axios from 'axios'
import * as path from 'path'
import { AppModule } from './app.module'
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter'

const INSECURE_DEFAULTS = [
  'your_super_secret_jwt_key_change_in_production',
  'your_super_secret_refresh_key_change_in_production',
  'your_32_char_encryption_key_here',
  'chatflow_jwt_secret_dev_only',
]

function validateEnv(config: ConfigService) {
  const isProd = config.get('NODE_ENV') === 'production'
  const problems: string[] = []
  for (const key of ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'ENCRYPTION_KEY']) {
    const value = config.get<string>(key)
    if (!value) problems.push(`${key} is not set`)
    else if (isProd && (INSECURE_DEFAULTS.includes(value) || value.includes('CHANGE_ME'))) problems.push(`${key} still uses the example value`)
  }
  if (isProd) {
    if ((config.get<string>('JWT_SECRET') || '').length < 32) problems.push('JWT_SECRET must be at least 32 characters')
    if ((config.get<string>('ENCRYPTION_KEY') || '').length < 32) problems.push('ENCRYPTION_KEY must be at least 32 characters')
    if (config.get('JWT_SECRET') === config.get('JWT_REFRESH_SECRET')) problems.push('JWT_SECRET and JWT_REFRESH_SECRET must differ')
    const usesMeta = config.get('WHATSAPP_PROVIDER') === 'meta' || config.get('META_MESSAGING_PROVIDER') === 'meta'
    if (usesMeta && !config.get('META_APP_SECRET')) problems.push('META_APP_SECRET is required to verify Meta webhooks')
    if (config.get('STRIPE_SECRET_KEY') && !config.get('STRIPE_WEBHOOK_SECRET')) problems.push('STRIPE_WEBHOOK_SECRET is required when Stripe is enabled')
  }
  if (problems.length) {
    const message = `Invalid environment configuration:\n - ${problems.join('\n - ')}`
    if (isProd) throw new Error(message)
    Logger.warn(message, 'Bootstrap')
  }
}

async function bootstrap() {
  // rawBody is required to verify Stripe and Meta webhook signatures
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, rawBody: true })
  const config = app.get(ConfigService)
  validateEnv(config)

  const isProd = config.get('NODE_ENV') === 'production'
  const port = config.get<number>('PORT', 4000)
  const frontendUrl = config.get<string>('FRONTEND_URL', 'http://localhost:3000')

  axios.defaults.timeout = 20_000

  // Enable only when running behind a reverse proxy / load balancer (otherwise X-Forwarded-For is spoofable)
  if (config.get('TRUST_PROXY') === 'true') app.set('trust proxy', 1)
  app.use(helmet({ contentSecurityPolicy: isProd ? undefined : false, crossOriginResourcePolicy: { policy: 'cross-origin' } }))
  app.use(compression({ threshold: 1024, level: 6 }))
  app.use(cookieParser())
  app.useBodyParser('json', { limit: '5mb' })

  // Strip NUL bytes (\u0000) and prototype-pollution keys from JSON bodies & query params
  // so PostgreSQL UTF-8 text columns never throw unhandled 500 errors on malformed input.
  const sanitizeInput = (val: any, depth = 0): any => {
    if (depth > 12 || val == null) return val
    if (typeof val === 'string') return val.includes('\u0000') ? val.replace(/\u0000/g, '') : val
    if (Array.isArray(val)) return val.map(v => sanitizeInput(v, depth + 1))
    if (typeof val === 'object' && !Buffer.isBuffer(val) && Object.getPrototypeOf(val) === Object.prototype) {
      for (const k of Object.keys(val)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          delete val[k]
          continue
        }
        val[k] = sanitizeInput(val[k], depth + 1)
      }
    }
    return val
  }
  app.use((req: any, _res: any, next: any) => {
    if (req.body && typeof req.body === 'object') sanitizeInput(req.body)
    if (req.query && typeof req.query === 'object') sanitizeInput(req.query)
    next()
  })

  const extraOrigins = (config.get<string>('CORS_ORIGINS') || '').split(',').map(s => s.trim()).filter(Boolean)
  const allowedOrigins = new Set([frontendUrl, ...extraOrigins])
  if (!isProd) {
    for (const p of [3000, 3001, 3002]) {
      allowedOrigins.add(`http://localhost:${p}`)
      allowedOrigins.add(`http://127.0.0.1:${p}`)
    }
  }

  app.enableCors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
  })

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      transformOptions: { enableImplicitConversion: true },
    }),
  )
  app.useGlobalFilters(new AllExceptionsFilter())

  app.setGlobalPrefix('api/v1')

  // Never expose WhatsApp QR credentials over HTTP even if an old directory exists under uploads/
  app.use('/uploads/wa-qr-auth', (_req: any, res: any) => res.status(403).json({ message: 'Forbidden' }))

  // Locally stored uploads (STORAGE_PROVIDER=local). Files are served with a download-safe content type.
  app.useStaticAssets(path.resolve(config.get('LOCAL_UPLOAD_PATH', './uploads')), {
    prefix: '/uploads/',
    index: false,
    dotfiles: 'deny',
    setHeaders: res => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'")
    },
  })

  if (!isProd || config.get('ENABLE_SWAGGER') === 'true') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('ChatFlow AI API')
      .setDescription('WhatsApp Business SaaS Platform API')
      .setVersion('1.0')
      .addBearerAuth()
      .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'api-key')
      .build()
    const document = SwaggerModule.createDocument(app, swaggerConfig)
    SwaggerModule.setup('api/docs', app, document)
  }

  app.enableShutdownHooks()
  await app.listen(port)
  Logger.log(`ChatFlow API running on port ${port}`, 'Bootstrap')
}

bootstrap()
