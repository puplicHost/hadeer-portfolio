import localContent from '~/data/content.json'
import type { SitePayload } from '~/types/site'

/**
 * The site content is served from a local JSON file (data/content.json).
 * The shape is identical to the former Supabase payload so the rest of the
 * app and the admin panel keep working unchanged.
 */
export function usePublicSite() {
  return useAsyncData<SitePayload>('public-site', async () => {
    const payload = localContent as unknown as SitePayload
    return {
      chapters: payload.chapters ?? [],
      brands: payload.brands ?? [],
      settings: payload.settings ?? {},
    }
  })
}
