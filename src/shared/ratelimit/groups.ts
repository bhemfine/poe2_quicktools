/**
 * Trade request groups starting with this run in the background (e.g. reward prices). They never
 * cancel other queued requests, and a new price check may cancel them (they retry later).
 */
export const BACKGROUND_GROUP_PREFIX = 'bg:'
