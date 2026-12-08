import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../services/api'
import { DocumentsPage } from './DocumentsPage'

vi.mock('../services/api', () => ({
  api: {
    documents: vi.fn(),
    deleteDocument: vi.fn(),
    downloadUrl: vi.fn((id: number) => `/api/documents/${id}/download`),
    documentPreviewUrl: vi.fn((id: number) => `/api/documents/${id}/preview`),
  },
}))

describe('DocumentsPage', () => {
  beforeEach(() => {
    vi.mocked(api.documents).mockResolvedValue([
      {
        id: 2,
        document_type: 'booking_confirmation',
        name: 'BK-2026-002_Booking-Confirmation_v1.pdf',
        client_id: 4,
        client_name: 'Example Client',
        booking_id: 2,
        booking_reference: 'BK-2026-002',
        invoice_id: null,
        invoice_reference: null,
        reference: 'BK-2026-002',
        version: 1,
        status: 'draft',
        created_at: '2026-10-29T12:00:00',
        content_hash: 'abc123',
        template_version: '1.0.0',
      },
    ])
    vi.mocked(api.deleteDocument).mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  afterEach(() => vi.restoreAllMocks())

  it('deletes a selected library PDF after confirmation', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DocumentsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await user.click(
      await screen.findByRole('button', {
        name: 'Delete BK-2026-002_Booking-Confirmation_v1.pdf',
      }),
    )

    await waitFor(() => expect(vi.mocked(api.deleteDocument).mock.calls[0]?.[0]).toBe(2))
    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining('Permanently delete BK-2026-002_Booking-Confirmation_v1.pdf'),
    )
  })

  it('closes a saved PDF preview from its preview panel', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DocumentsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await user.click(await screen.findByRole('button', { name: 'Preview' }))
    expect(await screen.findByTitle('Saved document PDF preview')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByTitle('Saved document PDF preview')).not.toBeInTheDocument()
  })

  it('shows the original as finalized and nests its signed copy beneath it', async () => {
    vi.mocked(api.documents).mockResolvedValue([
      {
        id: 8,
        document_type: 'agreement',
        name: 'AGR-2026-005_Signed-Copy_v2.pdf',
        client_id: 4,
        client_name: 'Example Client',
        booking_id: null,
        booking_reference: null,
        invoice_id: null,
        invoice_reference: null,
        reference: 'AGR-2026-005',
        version: 2,
        status: 'final',
        created_at: '2026-11-05T12:00:00',
        content_hash: 'signed-hash',
        template_version: 'signed-pdf-upload',
      },
      {
        id: 7,
        document_type: 'agreement',
        name: 'AGR-2026-005_Master-Agreement_v1.pdf',
        client_id: 4,
        client_name: 'Example Client',
        booking_id: null,
        booking_reference: null,
        invoice_id: null,
        invoice_reference: null,
        reference: 'AGR-2026-005',
        version: 1,
        status: 'pending',
        created_at: '2026-11-04T12:00:00',
        content_hash: 'original-hash',
        template_version: '1.0.0',
      },
    ])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DocumentsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const originalRow = (await screen.findByText('AGR-2026-005_Master-Agreement_v1.pdf')).closest(
      'tr',
    )
    const signedRow = screen.getByText('AGR-2026-005_Signed-Copy_v2.pdf').closest('tr')

    expect(originalRow).toHaveTextContent('Finalized')
    expect(signedRow).toHaveClass('document-row--signed-copy')
    expect(signedRow).toHaveTextContent('↳')
    expect(signedRow).toHaveTextContent('Signed copy of AGR-2026-005_Master-Agreement_v1.pdf')
    expect(originalRow?.nextElementSibling).toBe(signedRow)
  })

  it('nests related uploads under their document and groups standalone reference files', async () => {
    vi.mocked(api.documents).mockResolvedValue([
      {
        id: 22,
        document_type: 'uploaded_file',
        name: 'Signed booking confirmation.pdf',
        client_id: 4,
        client_name: 'Example Client',
        booking_id: 2,
        booking_reference: 'BK-2026-002',
        invoice_id: null,
        invoice_reference: null,
        reference: 'FILE-22',
        version: 1,
        status: 'final',
        created_at: '2026-11-05T13:00:00',
        content_hash: 'uploaded-hash',
        template_version: 'user-upload-v1',
        related_entity_type: 'booking',
        related_entity_id: 2,
        related_reference: 'BK-2026-002',
      },
      {
        id: 23,
        document_type: 'uploaded_file',
        name: 'Photographer W9.pdf',
        client_id: null,
        client_name: null,
        booking_id: null,
        booking_reference: null,
        invoice_id: null,
        invoice_reference: null,
        reference: 'FILE-23',
        version: 1,
        status: 'final',
        created_at: '2026-11-04T13:00:00',
        content_hash: 'reference-hash',
        template_version: 'user-upload-v1',
        related_entity_type: null,
        related_entity_id: null,
        related_reference: null,
      },
      {
        id: 2,
        document_type: 'booking_confirmation',
        name: 'BK-2026-002_Booking-Confirmation_v1.pdf',
        client_id: 4,
        client_name: 'Example Client',
        booking_id: 2,
        booking_reference: 'BK-2026-002',
        invoice_id: null,
        invoice_reference: null,
        reference: 'BK-2026-002',
        version: 1,
        status: 'pending',
        created_at: '2026-10-29T12:00:00',
        content_hash: 'booking-hash',
        template_version: '1.0.0',
      },
    ])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DocumentsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const parentRow = (await screen.findByText('BK-2026-002_Booking-Confirmation_v1.pdf')).closest(
      'tr',
    )
    const attachedRow = screen.getByText('Signed booking confirmation.pdf').closest('tr')
    const groupRow = screen.getByRole('columnheader', { name: 'Reference uploads' }).closest('tr')
    const standaloneRow = screen.getByText('Photographer W9.pdf').closest('tr')

    expect(attachedRow).toHaveClass('document-row--signed-copy')
    expect(attachedRow).toHaveTextContent('↳')
    expect(parentRow?.nextElementSibling).toBe(attachedRow)
    expect(groupRow?.nextElementSibling).toBe(standaloneRow)
    expect(standaloneRow).toHaveTextContent('↳')
  })
})
