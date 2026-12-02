import { useEffect, useLayoutEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from './UiPrimitives';

const DEFAULT_ZOOM = 100;
const MIN_ZOOM = 80;
const MAX_ZOOM = 150;
const ZOOM_STEP = 10;
const ZOOM_STORAGE_KEY = 'cfp-app-zoom';

function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

function readSavedZoom(): number {
  const savedZoom = window.localStorage.getItem(ZOOM_STORAGE_KEY);
  if (savedZoom === null) return DEFAULT_ZOOM;

  const parsedZoom = Number(savedZoom);
  return Number.isFinite(parsedZoom) ? clampZoom(parsedZoom) : DEFAULT_ZOOM;
}

export function ZoomControls() {
  const [zoom, setZoom] = useState(readSavedZoom);

  useLayoutEffect(() => {
    document.documentElement.style.zoom = `${zoom}%`;
    window.localStorage.setItem(ZOOM_STORAGE_KEY, String(zoom));
  }, [zoom]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;

      if (event.key === '0') {
        event.preventDefault();
        setZoom(DEFAULT_ZOOM);
      } else if (['+', '=', 'Add'].includes(event.key)) {
        event.preventDefault();
        setZoom((current) => clampZoom(current + ZOOM_STEP));
      } else if (['-', '_', 'Subtract'].includes(event.key)) {
        event.preventDefault();
        setZoom((current) => clampZoom(current - ZOOM_STEP));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div
      role="group"
      aria-label="Screen zoom controls"
      className="fixed bottom-4 right-4 z-60 flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-1 shadow-md"
    >
      <Button
        variant="ghost"
        size="sm"
        className="h-9! w-9! min-h-0! px-0!"
        onClick={() => setZoom((current) => clampZoom(current - ZOOM_STEP))}
        disabled={zoom <= MIN_ZOOM}
        aria-label="Zoom out"
        title="Zoom out (Ctrl+-)"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-9! min-h-0! px-2! text-xs tabular-nums"
        onClick={() => setZoom(DEFAULT_ZOOM)}
        aria-label={`Reset zoom to 100 percent; current zoom is ${zoom} percent`}
        title="Reset zoom (Ctrl+0)"
      >
        {zoom}%
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-9! w-9! min-h-0! px-0!"
        onClick={() => setZoom((current) => clampZoom(current + ZOOM_STEP))}
        disabled={zoom >= MAX_ZOOM}
        aria-label="Zoom in"
        title="Zoom in (Ctrl++)"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
