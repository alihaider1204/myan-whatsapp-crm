import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import ChatbotBuilder from '@/views/ChatbotBuilder'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <ChatbotBuilder />
    </Suspense>
  )
}
