import { useCallback, useEffect, useRef, useState } from 'react';

import { queryArticles, type Article } from './db';
import { fetchOlder, searchRemote } from './sync';

const PAGE = 40;

/** Liste paginée lue depuis le cache local ; complète depuis le Worker en fin de liste. */
export function useArticles(sources: string[], search: string, hideRead: boolean) {
  const [items, setItems] = useState<Article[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [end, setEnd] = useState(false);

  const key = `${sources.join(',')}|${search}|${hideRead}`;
  const keyRef = useRef(key);
  keyRef.current = key;
  const busy = useRef(false);

  const reload = useCallback(async () => {
    const k = key;
    // Recherche : on interroge aussi l'historique du serveur (90 jours)
    if (search.trim().length >= 2) await searchRemote(search, sources).catch(() => 0);
    if (keyRef.current !== k) return;
    const rows = await queryArticles({ sources, search, hideRead, limit: PAGE });
    if (keyRef.current !== k) return;
    setItems(rows);
    setEnd(false);
    setInitialLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = useCallback(async () => {
    if (busy.current || end || items.length === 0) return;
    busy.current = true;
    setLoadingMore(true);
    const k = key;
    try {
      const last = items[items.length - 1];
      let rows = await queryArticles({ sources, search, hideRead, after: last, limit: PAGE });
      if (rows.length < PAGE && !search) {
        const anchor = rows.length ? rows[rows.length - 1] : last;
        const added = await fetchOlder(sources, anchor).catch(() => 0);
        if (added > 0) rows = await queryArticles({ sources, search, hideRead, after: last, limit: PAGE });
      }
      if (keyRef.current !== k) return;
      if (rows.length === 0) setEnd(true);
      else
        setItems((prev) => {
          const seen = new Set(prev.map((a) => a.url));
          return [...prev, ...rows.filter((r) => !seen.has(r.url))];
        });
    } finally {
      busy.current = false;
      setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, items, end]);

  return { items, initialLoading, loadingMore, end, reload, loadMore };
}
