import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { toast } from '@/store/toast.store'
import { wasErrorShown } from '@/lib/api'

const httpStatus = (error: unknown) => (isAxiosError(error) ? error.response?.status : undefined)

export const queryClient = new QueryClient({
  // Every failed mutation shows an error toast unless it opts out with meta: { silent: true }
  // or the caller already displayed it inline (its onError runs after this, hence the delay).
  mutationCache: new MutationCache({
    onError: (error, _vars, _ctx, mutation) => {
      if (mutation.meta?.silent) return
      setTimeout(() => {
        if (!wasErrorShown(error)) toast.error(error)
      }, 50)
    },
  }),
  queryCache: new QueryCache({
    onError: (error, query) => {
      const status = httpStatus(error)
      if (query.meta?.silent || status === 401 || status === 404) return
      // Only surface background-load failures once per query
      if (query.state.dataUpdateCount === 0) toast.error(error, 'Could not load data')
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 15 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: (count, error) => {
        const status = httpStatus(error)
        if (status && status >= 400 && status < 500) return false
        return count < 1
      },
    },
  },
})
