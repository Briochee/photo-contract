import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../services/api'
import type { Client, Invoice } from '../types'
import { InvoicesPage } from './InvoicesPage'

vi.mock('../services/api', () => ({
  api: { invoices: vi.fn(), deleteInvoice: vi.fn() },
}))

const client: Client = {
  id: 1,
  legal_name: 'Example Client',
  display_name: null,
  mailing_address: '',
  primary_contact_name: '',
  primary_contact_title: '',
  contact_email: '',
  contact_phone: '',
  notes: '',
  created_at: '2026-12-01T12:00:00',
  updated_at: '2026-12-01T12:00:00',
}

function makeInvoice(id: number, recordStatus: 'draft' | 'issued'): Invoice {
  return {
    id,
    invoice_ref: `INV-2026-${String(id).padStart(3, '0')}`,
    booking_id: 10,
    booking_ref: 'BK-2026-010',
    client,
    event_name: 'Portrait session',
    event_date: '2026-12-03',
    version: 1,
    revision_of_id: null,
    replaced_by_id: null,
    is_current: true,
    invoice_date: '2026-12-01',
    due_date: '2026-12-16',
    status: recordStatus,
    record_status: recordStatus,
    tax_mode: 'none',
    tax_rate: '0',
    line_items: [],
    subtotal_cents: 0,
    tax_cents: 0,
    total_cents: 0,
    amount_paid_cents: 0,
    balance_due_cents: 0,
    notes: '',
    payments: [],
    created_at: '2026-12-01T12:00:00',
    issued_at: recordStatus === 'draft' ? null : '2026-12-01T12:00:00Z',
  }
}

describe('InvoicesPage', () => {
  beforeEach(() => {
    vi.mocked(api.invoices).mockResolvedValue([])
    vi.mocked(api.deleteInvoice).mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('offers invoice creation without requiring an accepted booking', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <InvoicesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByText(/any saved booking/i)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Create invoice' })[0]).toHaveAttribute(
      'href',
      '/invoices/new',
    )
  })

  it('deletes draft invoices but keeps issued invoices', async () => {
    const draft = makeInvoice(2, 'draft')
    const issued = makeInvoice(3, 'issued')
    vi.mocked(api.invoices).mockResolvedValueOnce([draft, issued]).mockResolvedValueOnce([issued])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <InvoicesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const draftRow = await screen.findByRole('row', { name: new RegExp(draft.invoice_ref) })
    const issuedRow = screen.getByRole('row', { name: new RegExp(issued.invoice_ref) })
    const deleteButton = within(draftRow).getByRole('button', {
      name: `Delete draft invoice ${draft.invoice_ref}`,
    })
    expect(within(issuedRow).queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()

    await user.click(deleteButton)

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(draft.invoice_ref))
    await waitFor(() => expect(api.deleteInvoice).toHaveBeenCalledWith(draft.id))
    expect(
      await screen.findByRole('row', { name: new RegExp(issued.invoice_ref) }),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(
        screen.queryByRole('row', { name: new RegExp(draft.invoice_ref) }),
      ).not.toBeInTheDocument(),
    )
  })
})
