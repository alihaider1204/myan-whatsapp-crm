import { Processor, WorkerHost } from '@nestjs/bullmq'
import { Job } from 'bullmq'
import { MessagesService } from '../modules/messages/messages.service'

@Processor('chatbot-replies', { lockDuration: 120_000, drainDelay: 30, stalledInterval: 120_000 })
export class ChatbotReplyProcessor extends WorkerHost {
  constructor(private messages: MessagesService) { super() }
  async process(job: Job) { return this.messages.deliverChatbotReplies(job.data.orgId, job.data.conversationId) }
}
