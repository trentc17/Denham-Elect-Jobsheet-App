import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button } from '../components/ui';

const isDisabled = html => /<button[^>]*\sdisabled=""/.test(html);

describe('Button', () => {
  it('is disabled while loading, even if the caller passes disabled={false}', () => {
    expect(isDisabled(renderToStaticMarkup(<Button loading disabled={false}>Approve</Button>))).toBe(true);
    expect(isDisabled(renderToStaticMarkup(<Button loading>Approve</Button>))).toBe(true);
  });

  it('follows the caller when not loading', () => {
    expect(isDisabled(renderToStaticMarkup(<Button disabled={false}>Approve</Button>))).toBe(false);
    expect(isDisabled(renderToStaticMarkup(<Button disabled>Approve</Button>))).toBe(true);
    expect(isDisabled(renderToStaticMarkup(<Button>Approve</Button>))).toBe(false);
  });

  it('marks itself busy for screen readers while loading', () => {
    expect(renderToStaticMarkup(<Button loading>Save</Button>)).toContain('aria-busy="true"');
  });
});
