import type { Meta, StoryObj } from '@storybook/react'
import { PdfCanvasViewer } from './pdf-canvas-viewer'

const meta = {
  title: 'Core UI Primitives/Data Display/PdfCanvasViewer',
  component: PdfCanvasViewer,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component:
          'Zero-`react-pdf`, CSP-safe sandboxed PDF canvas viewer powered by an injected `pdfjs-dist` (v4/v5/v6) module or custom `rendererAdapter`. ' +
          'Enforces hardened security defaults (`enableScripting: false`, `isEvalSupported: false`, `disableAutoFetch: true`, `disableRange: true`, `disableStream: true`, `enableXfa: false`, `useSystemFonts: false`, `withCredentials: false`), sanitized resource URL options, and consumer-owned local `workerSrc`.',
      },
    },
  },
  tags: ['autodocs'],
  argTypes: {
    file: {
      control: 'text',
      description: 'URL or File instance of the PDF document.',
    },
    scale: {
      control: { type: 'range', min: 0.5, max: 3, step: 0.1 },
      description: 'Initial zoom scale.',
    },
    maxWidth: {
      control: 'number',
      description: 'Maximum rendered page width in CSS pixels.',
    },
    sandboxed: {
      control: 'boolean',
      description: 'Enforces hardened pdf.js sandbox defaults.',
    },
    showDownload: {
      control: 'boolean',
      description: 'Displays the toolbar download button.',
    },
    showPrint: {
      control: 'boolean',
      description: 'Displays the toolbar print button.',
    },
  },
  args: {
    file: '/sample.pdf',
    scale: 1,
    maxWidth: 600,
    sandboxed: true,
    showDownload: true,
    showPrint: true,
  },
} satisfies Meta<typeof PdfCanvasViewer>

export default meta
type Story = StoryObj<typeof meta>

export const CustomRendererAdapter: Story = {
  args: {
    file: '/sample-invoice.pdf',
    rendererAdapter: ({ file, pageNumber, scale, rotation, sandboxed }) => (
      <div className="flex h-72 w-96 flex-col items-center justify-center rounded-md border border-border bg-card p-6 text-center shadow-sm">
        <p className="text-sm font-semibold text-foreground">{String(file)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Page {pageNumber} · Scale {scale.toFixed(1)}x · Rotation {rotation}° · Sandboxed:{' '}
          {sandboxed ? 'Yes' : 'No'}
        </p>
      </div>
    ),
  },
}

export const UnconfiguredEngineFallback: Story = {
  args: {
    file: '/sample-invoice.pdf',
    showDownload: false,
    showPrint: false,
  },
  parameters: {
    docs: {
      description: {
        story: 'Displays an accessible configuration alert when neither `pdfjsLib` nor `rendererAdapter` is provided.',
      },
    },
  },
}
