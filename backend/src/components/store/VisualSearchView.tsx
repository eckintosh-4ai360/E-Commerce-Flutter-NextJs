'use client';

import { AlertCircle, Camera, ImagePlus, RotateCcw, ScanSearch, Search } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { apiFetch, errorMessage } from '@/lib/client/api';
import { shopHref, parseCatalogFilters } from '@/lib/catalog-params';
import type { StoreProduct } from '@/lib/types';

import { ProductCard } from './ProductCard';
import { EmptyState } from './ui';

type SearchResult = {
  engine: 'hybrid' | 'visual';
  analysis: {
    isProduct: boolean;
    label: string;
    category: string | null;
    colors: string[];
  } | null;
  products: Array<StoreProduct & { matchScore: number }>;
};

type State =
  | { status: 'idle' }
  | { status: 'searching' }
  | { status: 'done'; result: SearchResult }
  | { status: 'error'; message: string };

const maxSide = 768;

/**
 * Shrinks the photo in the browser before upload: phone photos are often
 * several megabytes, and the search needs only a few hundred pixels.
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    return blob ?? file;
  } catch {
    // The browser could not decode it; let the server try the original.
    return file;
  }
}

/**
 * The API returns absolute image URLs for the mobile app; on this site,
 * same-origin photos are made relative again so Next.js can optimise them.
 */
function withLocalImages<P extends StoreProduct>(product: P): P {
  const local = (value: string) => {
    try {
      const url = new URL(value, window.location.href);
      return url.origin === window.location.origin ? `${url.pathname}${url.search}` : value;
    } catch {
      return value;
    }
  };
  return { ...product, images: product.images.map(local) };
}

export function VisualSearchView() {
  const [state, setState] = useState<State>({ status: 'idle' });
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const search = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/') && file.type !== '') {
      setState({ status: 'error', message: 'Please choose a photo (JPG, PNG or WebP).' });
      return;
    }

    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;

    setPreview(URL.createObjectURL(file));
    setState({ status: 'searching' });

    try {
      const body = new FormData();
      body.append('image', await shrinkPhoto(file), 'photo.jpg');
      const result = await apiFetch<SearchResult>('/api/visual-search', {
        method: 'POST',
        body,
        signal: controller.signal,
      });
      setState({
        status: 'done',
        result: { ...result, products: result.products.map(withLocalImages) },
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setState({ status: 'error', message: errorMessage(error, 'The search failed. Please try again.') });
    }
  }, []);

  // A screenshot can be pasted straight onto the page.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files ?? []).find((item) =>
        item.type.startsWith('image/'),
      );
      if (file) {
        event.preventDefault();
        void search(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [search]);

  const onFileChosen = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void search(file);
  };

  const reset = () => {
    request.current?.abort();
    setPreview(null);
    setState({ status: 'idle' });
  };

  const analysis = state.status === 'done' ? state.result.analysis : null;
  const products = state.status === 'done' ? state.result.products : [];
  const textQuery = analysis?.label ? shopHref(parseCatalogFilters({}), { search: analysis.label }) : null;

  return (
    <div className="container visual-search">
      <h1 className="page-title">Search by photo</h1>
      <p className="page-subtitle">
        Upload or snap a photo of something you like and we&apos;ll find similar items in our store.
      </p>

      <input ref={galleryInput} type="file" accept="image/*" hidden onChange={onFileChosen} />
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={onFileChosen}
      />

      <section
        className={`visual-search__panel${dragging ? ' is-dragging' : ''}${preview ? ' has-preview' : ''}`}
        aria-label="Your photo"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files?.[0];
          if (file) void search(file);
        }}
      >
        {preview ? (
          <div className="visual-search__preview">
            {/* A local object URL, so next/image cannot optimise it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Your photo" />
            {state.status === 'searching' ? (
              <div className="visual-search__scanning" role="status">
                <div className="spinner" />
                <span>Finding similar items…</span>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="visual-search__prompt">
            <span className="visual-search__icon" aria-hidden="true">
              <ScanSearch size={36} />
            </span>
            <p className="visual-search__hint">
              Drag a photo here, paste a screenshot, or choose one below.
            </p>
          </div>
        )}

        <div className="visual-search__actions">
          <button type="button" className="btn btn-primary" onClick={() => galleryInput.current?.click()}>
            <ImagePlus size={18} aria-hidden="true" />
            {preview ? 'Choose another photo' : 'Upload a photo'}
          </button>
          <button
            type="button"
            className="btn btn-outline visual-search__camera"
            onClick={() => cameraInput.current?.click()}
          >
            <Camera size={18} aria-hidden="true" />
            Take a photo
          </button>
          {preview ? (
            <button type="button" className="btn btn-ghost" onClick={reset}>
              <RotateCcw size={16} aria-hidden="true" />
              Start over
            </button>
          ) : null}
        </div>
        <p className="visual-search__privacy">
          Your photo is only used for this search and is not saved.
        </p>
      </section>

      <div aria-live="polite">
        {state.status === 'error' ? (
          <div className="alert alert--error visual-search__alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{state.message}</span>
          </div>
        ) : null}

        {state.status === 'done' ? (
          <section className="visual-search__results" aria-label="Similar products">
            <div className="visual-search__summary">
              <h2>
                {products.length > 0
                  ? `${products.length} similar item${products.length === 1 ? '' : 's'}`
                  : 'No similar items yet'}
              </h2>
              {analysis?.label ? (
                <div className="chip-row">
                  <span className="chip is-active">Looks like: {analysis.label}</span>
                  {analysis.colors.slice(0, 2).map((color) => (
                    <span key={color} className="chip">{color}</span>
                  ))}
                  {analysis.category ? (
                    <Link href={shopHref(parseCatalogFilters({}), { category: analysis.category })} className="chip">
                      All {analysis.category}
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>

            {analysis && !analysis.isProduct ? (
              <div className="alert alert--warn visual-search__alert">
                <AlertCircle size={18} aria-hidden="true" />
                <span>
                  We couldn&apos;t spot a product clearly in this photo, so these are the closest
                  matches by look. A close-up of the item works best.
                </span>
              </div>
            ) : null}

            {products.length === 0 ? (
              <EmptyState
                icon={<Search size={40} />}
                title="Nothing similar in stock"
                action={
                  <Link href={textQuery ?? '/shop'} className="btn btn-primary">
                    {textQuery ? `Search for “${analysis?.label}”` : 'Browse the shop'}
                  </Link>
                }
              >
                Try a clearer photo of the item, or browse the shop. You can also ask us to buy it
                for you with <Link href="/buy-for-me">Buy for me</Link>.
              </EmptyState>
            ) : (
              <>
                <div className="product-grid">
                  {products.map((product, index) => (
                    <ProductCard key={product.id} product={product} priority={index < 4} />
                  ))}
                </div>
                <p className="visual-search__footer">
                  Not what you wanted?{' '}
                  {textQuery ? (
                    <>
                      <Link href={textQuery}>Search “{analysis?.label}” by name</Link> or{' '}
                    </>
                  ) : null}
                  ask us to source it with <Link href="/buy-for-me">Buy for me</Link>.
                </p>
              </>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
