import { useEffect, useRef, type ComponentRef, type Ref } from 'react';
import { ScrollView, type ScrollViewProps } from 'react-native';

import { WEB } from '../lib/web';

type ScrollRef = ComponentRef<typeof ScrollView>;

/**
 * Rangée défilante horizontale (puces de filtres, éditions…). Sur ordinateur, la molette la fait
 * défiler ; arrivée au bout, la molette fait de nouveau défiler la page.
 */
export function HScroll({ ref, ...props }: ScrollViewProps & { ref?: Ref<ScrollRef> }) {
  const inner = useRef<ScrollRef | null>(null);

  useEffect(() => {
    if (!WEB) return;
    const node = (inner.current as unknown as { getScrollableNode?: () => HTMLElement } | null)?.getScrollableNode?.();
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      // Pavé tactile qui défile déjà à l'horizontale : comportement natif
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = node.scrollWidth - node.clientWidth;
      const next = Math.min(max, Math.max(0, node.scrollLeft + e.deltaY));
      if (max <= 0 || next === node.scrollLeft) return;
      node.scrollLeft = next;
      e.preventDefault();
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  const setRef = (r: ScrollRef | null) => {
    inner.current = r;
    if (typeof ref === 'function') ref(r);
    else if (ref) ref.current = r;
  };

  return <ScrollView ref={setRef} horizontal showsHorizontalScrollIndicator={false} {...props} />;
}
