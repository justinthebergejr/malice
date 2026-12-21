import { useEffect, useState } from 'react';
import { coverFor, thumbnailVideoId } from '../../core/platform/cover';
import { jellyfinArtworkId } from '../../core/library/artwork';
import { jellyfinImageUrl } from '../../core/platform/jellyfin';

/**
 * `url`, upgraded to the song's square album cover when it is a YouTube video thumbnail.
 * A Jellyfin cover is read through Rust and shown from a blob URL (null until it arrives).
 */
export function useCover(url: string | null): string | null {
  const videoId = thumbnailVideoId(url);
  const jellyfin = jellyfinArtworkId(url);
  const [found, setFound] = useState<{ key: string; cover: string | null } | null>(null);
  useEffect(() => {
    if (!videoId && !jellyfin) return;
    let active = true;
    const request = jellyfin ? jellyfinImageUrl(jellyfin) : coverFor(videoId!);
    const key = jellyfin ?? videoId!;
    void request.then((cover) => { if (active) setFound({ key, cover }); });
    return () => { active = false; };
  }, [videoId, jellyfin]);
  if (jellyfin) return found?.key === jellyfin ? found.cover : null;
  return videoId && found?.key === videoId && found.cover ? found.cover : url;
}
