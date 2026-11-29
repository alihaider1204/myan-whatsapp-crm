import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { ConfigService } from '@nestjs/config'
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { randomUUID } from 'crypto'
import * as path from 'path'
import * as fs from 'fs'

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

/** Media types WhatsApp/Meta accept, mapped to our message type. */
const ALLOWED_MIME: Record<string, 'image' | 'video' | 'audio' | 'document'> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
  'video/3gpp': 'video',
  'audio/mpeg': 'audio',
  'audio/mp4': 'audio',
  'audio/aac': 'audio',
  'audio/ogg': 'audio',
  'audio/amr': 'audio',
  'application/pdf': 'document',
  'text/plain': 'document',
  'text/csv': 'document',
  'application/msword': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
  'application/vnd.ms-excel': 'document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'document',
  'application/vnd.ms-powerpoint': 'document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'document',
}

const SAFE_EXT = /^\.[a-z0-9]{1,8}$/i

export function mediaKindForMime(mime: string) {
  return ALLOWED_MIME[(mime || '').toLowerCase().split(';')[0].trim()]
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name)
  private s3: S3Client | null = null
  private bucket: string
  private localUploadPath: string

  constructor(private prisma: PrismaService, private config: ConfigService) {
    this.bucket = config.get('AWS_S3_BUCKET', 'chatflow')
    this.localUploadPath = path.resolve(config.get('LOCAL_UPLOAD_PATH', './uploads'))
    if (config.get('STORAGE_PROVIDER', 'local') === 's3') {
      this.s3 = new S3Client({
        region: config.get('AWS_REGION', 'us-east-1'),
        endpoint: config.get('S3_ENDPOINT') || undefined,
        credentials: { accessKeyId: config.get('AWS_ACCESS_KEY_ID'), secretAccessKey: config.get('AWS_SECRET_ACCESS_KEY') },
      })
    } else if (!fs.existsSync(this.localUploadPath)) {
      fs.mkdirSync(this.localUploadPath, { recursive: true })
    }
  }

  assertAllowed(file: Express.Multer.File | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException('No file uploaded')
    if (file.size > MAX_UPLOAD_BYTES) throw new BadRequestException('File is too large (max 25 MB)')
    const kind = mediaKindForMime(file.mimetype)
    if (!kind) throw new BadRequestException(`File type ${file.mimetype || 'unknown'} is not supported`)
    return kind
  }

  /** Stores a buffer and returns its storage key + public URL. */
  async store(orgId: string, buffer: Buffer, mimeType: string, originalName: string) {
    const ext = path.extname(originalName || '').toLowerCase()
    const key = `${orgId}/${randomUUID()}${SAFE_EXT.test(ext) ? ext : ''}`
    let url: string
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: buffer, ContentType: mimeType }))
      url = `${this.config.get('CDN_URL', `https://${this.bucket}.s3.amazonaws.com`)}/${key}`
    } else {
      const fileName = key.replace(/\//g, '_')
      fs.writeFileSync(path.join(this.localUploadPath, fileName), buffer)
      url = `${String(this.config.get('APP_URL', 'http://localhost:4000')).replace(/\/$/, '')}/uploads/${fileName}`
    }
    return { key, url }
  }

  async read(storageKey: string): Promise<{ buffer: Buffer; mimeType?: string }> {
    if (this.s3) {
      const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: storageKey }))
      const bytes = await res.Body?.transformToByteArray()
      if (!bytes) throw new NotFoundException('File not found')
      return { buffer: Buffer.from(bytes), mimeType: res.ContentType }
    }
    const file = path.join(this.localUploadPath, storageKey.replace(/\//g, '_'))
    if (!file.startsWith(this.localUploadPath) || !fs.existsSync(file)) throw new NotFoundException('File not found')
    return { buffer: fs.readFileSync(file) }
  }

  private async remove(storageKey: string) {
    try {
      if (this.s3) await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }))
      else {
        const file = path.join(this.localUploadPath, storageKey.replace(/\//g, '_'))
        if (file.startsWith(this.localUploadPath) && fs.existsSync(file)) fs.unlinkSync(file)
      }
    } catch (err: any) {
      this.logger.warn(`Could not delete stored file ${storageKey}: ${err?.message}`)
    }
  }

  async upload(orgId: string, file: Express.Multer.File) {
    this.assertAllowed(file)
    const { key, url } = await this.store(orgId, file.buffer, file.mimetype, file.originalname)
    return this.prisma.mediaFile.create({
      data: { orgId, name: file.originalname.slice(0, 200), mimeType: file.mimetype, size: file.size, url, storageKey: key },
    })
  }

  async list(orgId: string) {
    return this.prisma.mediaFile.findMany({ where: { orgId }, orderBy: { createdAt: 'desc' }, take: 200 })
  }

  async delete(orgId: string, id: string) {
    const file = await this.prisma.mediaFile.findFirst({ where: { id, orgId } })
    if (!file) throw new NotFoundException('File not found')
    await this.prisma.mediaFile.delete({ where: { id } })
    await this.remove(file.storageKey)
    return { message: 'File deleted' }
  }
}
