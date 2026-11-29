import { Module } from '@nestjs/common'
import { ChatbotController } from './chatbot.controller'
import { ChatbotService } from './chatbot.service'
import { GuidedSessionsService } from './guided-sessions.service'
import { GuidedConversationsController } from './guided-conversations.controller'

@Module({
  controllers: [ChatbotController, GuidedConversationsController],
  providers: [ChatbotService, GuidedSessionsService],
  exports: [ChatbotService, GuidedSessionsService],
})
export class ChatbotModule {}
