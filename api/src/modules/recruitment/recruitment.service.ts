import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import axios from 'axios'
import { PrismaService } from '../../prisma/prisma.service'

export const JOB_STATUSES = ['OPEN', 'PAUSED', 'CLOSED'] as const
export const EMPLOYMENT_TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT'] as const
export const CANDIDATE_STAGES = ['NEW', 'SCREENING', 'INTERVIEW', 'ASSESSMENT', 'OFFER', 'HIRED', 'REJECTED'] as const
export const CANDIDATE_SOURCES = ['DIRECT', 'WEBSITE', 'WHATSAPP', 'EMAIL', 'REFERRAL', 'LINKEDIN'] as const
export const MAX_CV_BYTES = 8 * 1024 * 1024

function extractReadableTextFromCv(file?: Express.Multer.File): string {
  if (!file?.buffer?.length) return ''
  const mime = (file.mimetype || '').toLowerCase()
  const ext = (file.originalname || '').toLowerCase().split('.').pop() || ''
  if (mime.includes('text') || ext === 'txt' || ext === 'md' || ext === 'csv') {
    return file.buffer.toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 12000)
  }
  // Lightweight printable-ASCII extraction from PDF/DOCX streams (zero external binary deps)
  const raw = file.buffer.toString('latin1')
  const runs = raw.match(/[A-Za-z0-9@._+,\-/:()\s]{4,}/g) || []
  const cleaned = runs
    .filter(s => !/^(obj|endobj|stream|endstream|xref|trailer|startxref|FlateDecode|FontDescriptor)/i.test(s.trim()))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, 12000)
}

function validateCvFile(file?: Express.Multer.File) {
  if (!file) return null
  if (!file.buffer?.length) throw new BadRequestException('Uploaded CV file is empty')
  if (file.buffer.length > MAX_CV_BYTES) throw new BadRequestException('CV file exceeds 8 MB limit')
  const ext = (file.originalname || '').toLowerCase().split('.').pop() || ''
  const allowedExts = new Set(['pdf', 'doc', 'docx', 'txt', 'png', 'jpg', 'jpeg'])
  if (!allowedExts.has(ext)) {
    throw new BadRequestException('Only PDF, DOC, DOCX, TXT, PNG, or JPG CV files are allowed')
  }
  const safeName = String(file.originalname || 'cv.pdf').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
  return {
    cvFileName: safeName,
    cvMimeType: file.mimetype || (ext === 'pdf' ? 'application/pdf' : 'application/octet-stream'),
    cvData: file.buffer,
    extractedText: extractReadableTextFromCv(file),
  }
}

export function scoreCandidateDeterministic(input: {
  name: string
  cvText?: string | null
  notes?: string | null
  city?: string | null
  jobTitle?: string | null
  requirements?: string | null
}): { aiScore: number; rating: number; matchedSkills: string[]; aiSummary: string } {
  const haystack = `${input.cvText || ''} ${input.notes || ''} ${input.city || ''}`.toLowerCase()
  const rawReqs = String(input.requirements || '')
    .split(/[,;\n/|•]+/)
    .map(s => s.trim())
    .filter(s => s.length >= 2)

  // Common UAE/GCC industrial & sales fallback skill keywords when no requirements are specified
  const keywords = rawReqs.length
    ? rawReqs.slice(0, 20)
    : ['sales', 'arabic', 'english', 'uae', 'dubai', 'excel', 'crm', 'machinery', 'b2b', 'driving', 'visa', 'customer']

  const matchedSkills: string[] = []
  for (const kw of keywords) {
    const clean = kw.toLowerCase().trim()
    if (clean && haystack.includes(clean)) {
      matchedSkills.push(kw)
    } else {
      // Partial token match for multi-word requirements (e.g. "Arabic speaking" -> "arabic")
      const tokens = clean.split(/\s+/).filter(t => t.length >= 4)
      if (tokens.length > 1 && tokens.some(t => haystack.includes(t))) {
        matchedSkills.push(kw)
      }
    }
  }

  const ratio = keywords.length ? matchedSkills.length / keywords.length : 0
  const expMatch = haystack.match(/(\d{1,2})\+?\s*(?:years?|yrs?)/i)
  const yearsExp = expMatch ? Math.min(15, Number(expMatch[1]) || 0) : 0
  const hasContent = haystack.trim().length >= 30

  let score = hasContent ? 42 : 35
  score += Math.round(ratio * 45)
  score += Math.min(13, yearsExp * 2)
  score = Math.max(15, Math.min(98, score))

  const rating = Number(Math.max(1, Math.min(5, (score / 20))).toFixed(1))
  const jobLabel = input.jobTitle ? ` for ${input.jobTitle}` : ''
  const expText = yearsExp ? ` Detected ~${yearsExp} yr${yearsExp === 1 ? '' : 's'} experience.` : ''
  const skillsText = matchedSkills.length
    ? ` Matched ${matchedSkills.length}/${keywords.length} target criteria (${matchedSkills.slice(0, 5).join(', ')}).`
    : ' Limited keyword overlap with job requirements — manual review recommended.'
  const verdict = score >= 75 ? 'Strong fit' : score >= 55 ? 'Moderate fit' : 'Low match'
  const aiSummary = `${verdict}${jobLabel} (${score}/100).${skillsText}${expText}`

  return { aiScore: score, rating, matchedSkills: [...new Set(matchedSkills)], aiSummary }
}

@Injectable()
export class RecruitmentService {
  private readonly logger = new Logger(RecruitmentService.name)

  constructor(private prisma: PrismaService, private config: ConfigService) {}

  // ── Job Openings ──────────────────────────────

  async listJobs(orgId: string, query: { status?: string; search?: string }) {
    const where: any = { orgId }
    if (query.status && JOB_STATUSES.includes(String(query.status).toUpperCase() as any)) {
      where.status = String(query.status).toUpperCase()
    }
    if (query.search) {
      const s = String(query.search).trim().slice(0, 100)
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { department: { contains: s, mode: 'insensitive' } },
        { location: { contains: s, mode: 'insensitive' } },
      ]
    }
    const jobs = await this.prisma.jobOpening.findMany({
      where,
      include: { _count: { select: { candidates: true } } },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 200,
    })
    return { data: jobs }
  }

  async createJob(orgId: string, body: any) {
    const title = String(body?.title || '').trim().slice(0, 160)
    if (!title) throw new BadRequestException('Job title is required')
    const employmentType = EMPLOYMENT_TYPES.includes(String(body?.employmentType || 'FULL_TIME').toUpperCase() as any)
      ? String(body.employmentType).toUpperCase()
      : 'FULL_TIME'
    const status = JOB_STATUSES.includes(String(body?.status || 'OPEN').toUpperCase() as any)
      ? String(body.status).toUpperCase()
      : 'OPEN'

    return this.prisma.jobOpening.create({
      data: {
        orgId,
        title,
        department: body?.department ? String(body.department).trim().slice(0, 80) : null,
        location: body?.location ? String(body.location).trim().slice(0, 80) : null,
        employmentType,
        salaryRange: body?.salaryRange ? String(body.salaryRange).trim().slice(0, 80) : null,
        requirements: body?.requirements ? String(body.requirements).trim().slice(0, 4000) : null,
        description: body?.description ? String(body.description).trim().slice(0, 5000) : null,
        status,
      },
    })
  }

  async updateJob(orgId: string, id: string, body: any) {
    const existing = await this.prisma.jobOpening.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Job opening not found')
    const data: Record<string, any> = {}
    if (body?.title !== undefined) {
      const t = String(body.title).trim().slice(0, 160)
      if (!t) throw new BadRequestException('Job title cannot be empty')
      data.title = t
    }
    if (body?.department !== undefined) data.department = body.department ? String(body.department).trim().slice(0, 80) : null
    if (body?.location !== undefined) data.location = body.location ? String(body.location).trim().slice(0, 80) : null
    if (body?.employmentType !== undefined && EMPLOYMENT_TYPES.includes(String(body.employmentType).toUpperCase() as any)) {
      data.employmentType = String(body.employmentType).toUpperCase()
    }
    if (body?.salaryRange !== undefined) data.salaryRange = body.salaryRange ? String(body.salaryRange).trim().slice(0, 80) : null
    if (body?.requirements !== undefined) data.requirements = body.requirements ? String(body.requirements).trim().slice(0, 4000) : null
    if (body?.description !== undefined) data.description = body.description ? String(body.description).trim().slice(0, 5000) : null
    if (body?.status !== undefined) {
      const st = String(body.status).toUpperCase()
      if (!JOB_STATUSES.includes(st as any)) throw new BadRequestException('Invalid job status')
      data.status = st
    }
    return this.prisma.jobOpening.update({ where: { id }, data })
  }

  async deleteJob(orgId: string, id: string) {
    const res = await this.prisma.jobOpening.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Job opening not found')
    return { message: 'Job opening deleted' }
  }

  // ── Candidates & Talent Pool ──────────────────

  async listCandidates(orgId: string, query: { jobId?: string; stage?: string; search?: string; minScore?: string }) {
    const where: any = { orgId }
    if (query.jobId === 'unassigned') where.jobId = null
    else if (query.jobId) where.jobId = String(query.jobId)
    if (query.stage && CANDIDATE_STAGES.includes(String(query.stage).toUpperCase() as any)) {
      where.stage = String(query.stage).toUpperCase()
    }
    if (query.minScore && Number.isFinite(Number(query.minScore))) {
      where.aiScore = { gte: Number(query.minScore) }
    }
    if (query.search) {
      const s = String(query.search).trim().slice(0, 100)
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { email: { contains: s, mode: 'insensitive' } },
        { phone: { contains: s, mode: 'insensitive' } },
        { city: { contains: s, mode: 'insensitive' } },
        { aiSummary: { contains: s, mode: 'insensitive' } },
      ]
    }
    const rows = await this.prisma.candidate.findMany({
      where,
      select: {
        id: true,
        orgId: true,
        jobId: true,
        name: true,
        email: true,
        phone: true,
        city: true,
        stage: true,
        rating: true,
        aiScore: true,
        aiSummary: true,
        matchedSkills: true,
        cvFileName: true,
        cvMimeType: true,
        cvText: true,
        source: true,
        notes: true,
        createdAt: true,
        updatedAt: true,
        job: { select: { id: true, title: true, department: true, location: true } },
      },
      orderBy: [{ aiScore: 'desc' }, { createdAt: 'desc' }],
      take: 300,
    })
    return { data: rows.map(r => ({ ...r, hasCv: Boolean(r.cvFileName) })) }
  }

  async createCandidate(orgId: string, body: any, file?: Express.Multer.File) {
    const name = String(body?.name || '').trim().slice(0, 140)
    if (!name) throw new BadRequestException('Candidate name is required')

    let jobId: string | null = null
    if (body?.jobId) {
      const job = await this.prisma.jobOpening.findFirst({ where: { id: String(body.jobId), orgId }, select: { id: true } })
      if (!job) throw new BadRequestException('Selected job opening does not exist in this company')
      jobId = job.id
    }

    const stage = CANDIDATE_STAGES.includes(String(body?.stage || 'NEW').toUpperCase() as any)
      ? String(body.stage).toUpperCase()
      : 'NEW'
    const source = CANDIDATE_SOURCES.includes(String(body?.source || 'DIRECT').toUpperCase() as any)
      ? String(body.source).toUpperCase()
      : 'DIRECT'
    const uploaded = validateCvFile(file)
    const combinedCvText = [body?.cvText ? String(body.cvText).trim() : '', uploaded?.extractedText || '']
      .filter(Boolean)
      .join('\n')
      .slice(0, 15000) || null

    const created = await this.prisma.candidate.create({
      data: {
        orgId,
        jobId,
        name,
        email: body?.email ? String(body.email).trim().slice(0, 160) : null,
        phone: body?.phone ? String(body.phone).trim().slice(0, 40) : null,
        city: body?.city ? String(body.city).trim().slice(0, 80) : null,
        stage,
        source,
        rating: body?.rating != null && body.rating !== '' ? Math.min(5, Math.max(0, Number(body.rating) || 0)) : null,
        notes: body?.notes ? String(body.notes).trim().slice(0, 4000) : null,
        cvFileName: uploaded?.cvFileName || null,
        cvMimeType: uploaded?.cvMimeType || null,
        cvData: uploaded?.cvData || null,
        cvText: combinedCvText,
      },
      select: {
        id: true,
        orgId: true,
        jobId: true,
        name: true,
        email: true,
        phone: true,
        city: true,
        stage: true,
        rating: true,
        aiScore: true,
        aiSummary: true,
        matchedSkills: true,
        cvFileName: true,
        cvText: true,
        source: true,
        notes: true,
        createdAt: true,
      },
    })

    // Auto-screen on upload if requested (default true when CV or cvText provided)
    const shouldAutoScreen = body?.autoScreen !== 'false' && body?.autoScreen !== false && Boolean(combinedCvText || body?.notes)
    if (shouldAutoScreen) {
      return this.screenCandidate(orgId, created.id, { autoAdvance: body?.autoAdvance === 'true' || body?.autoAdvance === true })
    }
    return { ...created, hasCv: Boolean(created.cvFileName) }
  }

  async updateCandidate(orgId: string, id: string, body: any, file?: Express.Multer.File) {
    const existing = await this.prisma.candidate.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Candidate not found')

    const data: Record<string, any> = {}
    if (body?.name !== undefined) {
      const n = String(body.name).trim().slice(0, 140)
      if (!n) throw new BadRequestException('Candidate name cannot be empty')
      data.name = n
    }
    if (body?.email !== undefined) data.email = body.email ? String(body.email).trim().slice(0, 160) : null
    if (body?.phone !== undefined) data.phone = body.phone ? String(body.phone).trim().slice(0, 40) : null
    if (body?.city !== undefined) data.city = body.city ? String(body.city).trim().slice(0, 80) : null
    if (body?.stage !== undefined) {
      const st = String(body.stage).toUpperCase()
      if (!CANDIDATE_STAGES.includes(st as any)) throw new BadRequestException(`Stage must be one of: ${CANDIDATE_STAGES.join(', ')}`)
      data.stage = st
    }
    if (body?.rating !== undefined) {
      data.rating = body.rating === null || body.rating === '' ? null : Math.min(5, Math.max(0, Number(body.rating) || 0))
    }
    if (body?.notes !== undefined) data.notes = body.notes ? String(body.notes).trim().slice(0, 4000) : null
    if (body?.cvText !== undefined) data.cvText = body.cvText ? String(body.cvText).trim().slice(0, 15000) : null
    if (body?.jobId !== undefined) {
      if (!body.jobId) {
        data.jobId = null
      } else {
        const job = await this.prisma.jobOpening.findFirst({ where: { id: String(body.jobId), orgId }, select: { id: true } })
        if (!job) throw new BadRequestException('Job opening not found')
        data.jobId = job.id
      }
    }
    const uploaded = validateCvFile(file)
    if (uploaded) {
      data.cvFileName = uploaded.cvFileName
      data.cvMimeType = uploaded.cvMimeType
      data.cvData = uploaded.cvData
      if (uploaded.extractedText) data.cvText = uploaded.extractedText
    }

    const updated = await this.prisma.candidate.update({
      where: { id },
      data,
      select: {
        id: true,
        orgId: true,
        jobId: true,
        name: true,
        email: true,
        phone: true,
        city: true,
        stage: true,
        rating: true,
        aiScore: true,
        aiSummary: true,
        matchedSkills: true,
        cvFileName: true,
        cvText: true,
        source: true,
        notes: true,
        updatedAt: true,
      },
    })
    return { ...updated, hasCv: Boolean(updated.cvFileName) }
  }

  async deleteCandidate(orgId: string, id: string) {
    const res = await this.prisma.candidate.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Candidate not found')
    return { message: 'Candidate deleted' }
  }

  async downloadCv(orgId: string, id: string) {
    const cand = await this.prisma.candidate.findFirst({
      where: { id, orgId },
      select: { cvFileName: true, cvMimeType: true, cvData: true },
    })
    if (!cand) throw new NotFoundException('Candidate not found')
    if (!cand.cvData?.length) throw new NotFoundException('No CV file uploaded for this candidate')
    return {
      fileName: cand.cvFileName || 'cv.pdf',
      mimeType: cand.cvMimeType || 'application/octet-stream',
      data: Buffer.from(cand.cvData),
    }
  }

  /** AI + Smart Deterministic CV Screening against the job's requirements */
  async screenCandidate(orgId: string, id: string, opts?: { autoAdvance?: boolean }) {
    const cand = await this.prisma.candidate.findFirst({
      where: { id, orgId },
      include: { job: { select: { title: true, requirements: true, description: true } } },
    })
    if (!cand) throw new NotFoundException('Candidate not found')

    let result = scoreCandidateDeterministic({
      name: cand.name,
      cvText: cand.cvText,
      notes: cand.notes,
      city: cand.city,
      jobTitle: cand.job?.title,
      requirements: cand.job?.requirements,
    })

    // Upgrade to OpenAI screening when OPENAI_API_KEY is configured
    const apiKey = this.config.get<string>('OPENAI_API_KEY')
    if (apiKey && (cand.cvText || cand.notes)) {
      try {
        const res = await axios.post(
          'https://api.openai.com/v1/chat/completions',
          {
            model: this.config.get('OPENAI_MODEL', 'gpt-4o-mini'),
            response_format: { type: 'json_object' },
            max_tokens: 300,
            temperature: 0.2,
            messages: [
              {
                role: 'system',
                content:
                  'You are an HR recruiter screening a candidate CV. Return strict JSON: {"aiScore": 0-100, "rating": 1.0-5.0, "matchedSkills": ["skill"], "aiSummary": "2 concise sentences"}.',
              },
              {
                role: 'user',
                content: `Job: ${cand.job?.title || 'General Talent Pool'}\nRequirements: ${cand.job?.requirements || 'General business & communication skills'}\nCandidate: ${cand.name} (${cand.city || 'Location N/A'})\nCV / Notes:\n${(cand.cvText || cand.notes || '').slice(0, 4000)}`,
              },
            ],
          },
          { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 15_000 },
        )
        const parsed = JSON.parse(res.data?.choices?.[0]?.message?.content || '{}')
        if (typeof parsed.aiScore === 'number' && parsed.aiSummary) {
          result = {
            aiScore: Math.max(0, Math.min(100, Math.round(parsed.aiScore))),
            rating: Number(Math.max(1, Math.min(5, Number(parsed.rating) || parsed.aiScore / 20)).toFixed(1)),
            matchedSkills: Array.isArray(parsed.matchedSkills) ? parsed.matchedSkills.slice(0, 12).map(String) : result.matchedSkills,
            aiSummary: String(parsed.aiSummary).slice(0, 600),
          }
        }
      } catch (err: any) {
        this.logger.warn(`OpenAI CV screening fallback used: ${err?.message || err}`)
      }
    }

    const nextStage = opts?.autoAdvance && cand.stage === 'NEW' && result.aiScore >= 70 ? 'SCREENING' : cand.stage
    const updated = await this.prisma.candidate.update({
      where: { id },
      data: {
        aiScore: result.aiScore,
        rating: cand.rating ?? result.rating,
        matchedSkills: result.matchedSkills,
        aiSummary: result.aiSummary,
        stage: nextStage,
      },
      select: {
        id: true,
        orgId: true,
        jobId: true,
        name: true,
        email: true,
        phone: true,
        city: true,
        stage: true,
        rating: true,
        aiScore: true,
        aiSummary: true,
        matchedSkills: true,
        cvFileName: true,
        cvText: true,
        source: true,
        notes: true,
        updatedAt: true,
      },
    })
    return { ...updated, hasCv: Boolean(updated.cvFileName) }
  }

  async getStats(orgId: string) {
    const [openJobs, candidates] = await Promise.all([
      this.prisma.jobOpening.count({ where: { orgId, status: 'OPEN' } }),
      this.prisma.candidate.findMany({ where: { orgId }, select: { stage: true, aiScore: true } }),
    ])
    const byStage: Record<string, number> = {}
    for (const st of CANDIDATE_STAGES) byStage[st] = 0
    let scoredSum = 0
    let scoredCount = 0
    for (const c of candidates) {
      byStage[c.stage] = (byStage[c.stage] || 0) + 1
      if (typeof c.aiScore === 'number') {
        scoredSum += c.aiScore
        scoredCount++
      }
    }
    return {
      openJobs,
      totalCandidates: candidates.length,
      avgAiScore: scoredCount ? Math.round(scoredSum / scoredCount) : 0,
      byStage,
    }
  }
}
