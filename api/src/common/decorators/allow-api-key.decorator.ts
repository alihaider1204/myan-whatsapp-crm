import { SetMetadata } from '@nestjs/common'

export const ALLOW_API_KEY = 'allowApiKey'
/** Allows the route to be called with an `x-api-key` header instead of a user JWT. */
export const AllowApiKey = () => SetMetadata(ALLOW_API_KEY, true)
