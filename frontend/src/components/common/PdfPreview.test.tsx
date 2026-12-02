import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../services/api'
import { PdfPreview } from './PdfPreview'

vi.mock('../../services/api', () => ({ api: { previewDocument: vi.fn() } }))

describe('PdfPreview', () => {
  const revokeObjectURL = vi.fn()

  beforeEach(() => {
    vi.mocked(api.previewDocument).mockResolvedValue('blob:temporary-preview')
    vi.stubGlobal('URL', { revokeObjectURL })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('closes an open preview and releases its temporary URL', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={queryClient}>
        <PdfPreview request={{ document_type: 'invoice', entity_id: 27 }} />
      </QueryClientProvider>,
    )

    const openPreview = screen.getByText('Open preview')
    const closePreview = screen.getByRole('button', { name: 'Close preview' })
    expect(openPreview).toHaveAttribute('aria-disabled', 'true')
    expect(closePreview).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Preview PDF' }))
    expect(await screen.findByTitle('PDF document preview')).toHaveAttribute(
      'src',
      'blob:temporary-preview',
    )

    expect(closePreview).toBeEnabled()
    await user.click(closePreview)

    await waitFor(() => {
      expect(screen.queryByTitle('PDF document preview')).not.toBeInTheDocument()
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:temporary-preview')
      expect(screen.getByText('Open preview')).toHaveAttribute('aria-disabled', 'true')
      expect(closePreview).toBeDisabled()
    })
  })
})
