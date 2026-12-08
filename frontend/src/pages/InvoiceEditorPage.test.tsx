import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../services/api'
import type { Booking, Client, Invoice, LineItem } from '../types'
import { InvoiceEditorPage } from './InvoiceEditorPage'

vi.mock('../services/api', () => ({
  api: {
    invoice: vi.fn(),
    bookings: vi.fn(),
    booking: vi.fn(),
    updateInvoice: vi.fn(),
    createInvoice: vi.fn(),
    previewDocument: vi.fn(),
    generateDocument: vi.fn(),
    issueInvoice: vi.fn(),
    addPayment: vi.fn(),
    reviseInvoice: vi.fn(),
    attachDocument: vi.fn(),
  },
}))

const client: Client = {
  id: 4,
  legal_name: 'Sample Client',
  display_name: null,
  mailing_address: '',
  primary_contact_name: '',
  primary_contact_title: '',
  contact_email: '',
  contact_phone: '',
  notes: '',
  created_at: '2026-11-01T12:00:00',
  updated_at: '2026-11-01T12:00:00',
}

const bookingCharge: LineItem = {
  id: 21,
  description: 'Portrait session',
  quantity: '1',
  unit: 'session',
  unit_rate: '500.00',
  unit_rate_cents: 50000,
  amount: '500.00',
  amount_cents: 50000,
  category: 'service',
}

const existingExpense: LineItem = {
  id: 51,
  description: 'Parking',
  quantity: '1',
  unit: 'expense',
  unit_rate: '25.00',
  unit_rate_cents: 2500,
  amount: '25.00',
  amount_cents: 2500,
  authorization_status: 'approved',
}

const availableExpense: LineItem = {
  id: 52,
  description: 'Assistant coverage',
  quantity: '2',
  unit: 'hours',
  unit_rate: '40.00',
  unit_rate_cents: 4000,
  amount: '80.00',
  amount_cents: 8000,
  authorization_status: 'approved',
}

const booking: Booking = {
  id: 14,
  booking_ref: 'BK-2026-014',
  client_id: client.id,
  client,
  agreement_id: null,
  agreement_date: null,
  event_name: 'Portrait session',
  event_type: 'Portrait',
  event_date: '2026-12-15',
  venue: '',
  venue_address: '',
  coverage_start: '10:00',
  coverage_end: '11:00',
  coverage_hours: '1',
  scope: '',
  delivery_method: 'Online gallery',
  delivery_deadline: '10 business days',
  special_deliverables: '',
  guaranteed_image_count: null,
  overtime_rate: '0',
  overtime_rate_cents: 0,
  payment_terms_days: 15,
  exceptions: '',
  status: 'pending',
  accepted_at: null,
  acceptance_reference: '',
  line_items: [bookingCharge],
  additional_expenses: [existingExpense, availableExpense],
  subtotal_cents: 50000,
  subtotal: '500.00',
  approved_expenses_total_cents: 10500,
  total_chargeable_cents: 60500,
  amendments: [],
  created_at: '2026-11-01T12:00:00',
  updated_at: '2026-11-01T12:00:00',
}

const invoice: Invoice = {
  id: 27,
  invoice_ref: 'INV-2026-027',
  booking_id: booking.id,
  booking_ref: booking.booking_ref,
  client,
  event_name: booking.event_name,
  event_date: booking.event_date,
  version: 1,
  revision_of_id: null,
  replaced_by_id: null,
  is_current: true,
  invoice_date: '2026-11-01',
  due_date: '2026-11-16',
  status: 'draft',
  record_status: 'draft',
  tax_mode: 'none',
  tax_rate: '0',
  line_items: [
    {
      ...bookingCharge,
      source_booking_line_item_id: bookingCharge.id,
      source_expense_id: null,
    },
    {
      ...existingExpense,
      source_booking_line_item_id: null,
      source_expense_id: '51' as unknown as number,
    },
  ],
  subtotal_cents: 52500,
  tax_cents: 0,
  total_cents: 52500,
  amount_paid_cents: 0,
  balance_due_cents: 52500,
  notes: '',
  payments: [],
  created_at: '2026-11-01T12:00:00',
  issued_at: null,
}

describe('InvoiceEditorPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.invoice).mockResolvedValue(invoice)
    vi.mocked(api.bookings).mockResolvedValue([booking])
    vi.mocked(api.booking).mockResolvedValue(booking)
  })

  it('does not offer an approved expense already on the invoice and removes a new expense after adding it', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/invoices/${invoice.id}`]}>
          <Routes>
            <Route path="/invoices/:invoiceId" element={<InvoiceEditorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await screen.findByText('Portrait session')
    expect(screen.queryByRole('button', { name: /Add Parking/ })).not.toBeInTheDocument()

    const previewToolbar = screen.getByRole('button', { name: 'Preview PDF' }).parentElement
    expect(previewToolbar).toHaveClass('pdf-preview-controls')
    expect(previewToolbar).toContainElement(screen.getByRole('button', { name: 'Save draft PDF' }))
    expect(previewToolbar).toContainElement(
      screen.getByRole('button', { name: 'Issue invoice · save final PDF' }),
    )

    const addAssistant = await screen.findByRole('button', { name: /Add Assistant coverage/ })
    await user.click(addAssistant)

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Add Assistant coverage/ })).toBeNull(),
    )
    const charges = screen.getByRole('group', { name: 'Invoice line items' })
    expect(within(charges).getAllByText('Assistant coverage')).toHaveLength(1)
  })

  it('records the final payment and sends an optional percentage service fee', async () => {
    const user = userEvent.setup()
    const issuedInvoice: Invoice = {
      ...invoice,
      status: 'issued',
      record_status: 'issued',
      issued_at: '2026-11-01T12:00:00',
    }
    const paidInvoice: Invoice = {
      ...issuedInvoice,
      status: 'paid',
      amount_paid_cents: issuedInvoice.total_cents,
      balance_due_cents: 0,
      payments: [
        {
          id: 1,
          paid_at: '2026-11-01',
          amount_cents: issuedInvoice.total_cents,
          amount: '525.00',
          method: 'Card',
          reference: '',
          notes: '',
          service_fee_mode: 'percentage',
          service_fee_value: '2.9',
          service_fee_cents: 1523,
          net_received_cents: 50977,
        },
      ],
    }
    vi.mocked(api.invoice).mockResolvedValueOnce(issuedInvoice).mockResolvedValue(paidInvoice)
    vi.mocked(api.addPayment).mockResolvedValue(paidInvoice)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/invoices/${invoice.id}`]}>
          <Routes>
            <Route path="/invoices/:invoiceId" element={<InvoiceEditorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: 'Record a payment' })
    await user.type(screen.getByLabelText('Amount ($)'), '525.00')
    await user.selectOptions(screen.getByLabelText('Service fee'), 'percentage')
    const feeRate = screen.getByLabelText('Fee rate (%)')
    await user.clear(feeRate)
    await user.type(feeRate, '2.9')
    await user.click(screen.getByRole('button', { name: 'Record payment' }))

    await waitFor(() =>
      expect(api.addPayment).toHaveBeenCalledWith(
        invoice.id,
        expect.objectContaining({
          amount: '525.00',
          service_fee_mode: 'percentage',
          service_fee_value: '2.9',
        }),
      ),
    )
    expect(await screen.findByText(/Payment recorded/)).toBeInTheDocument()
  })
})
