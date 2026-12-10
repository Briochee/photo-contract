import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { api } from '../services/api'
import type { EarningsSummary, Settings } from '../types'
import { EarningsPage } from './EarningsPage'

vi.mock('../services/api', () => ({
  api: {
    earnings: vi.fn(),
    settings: vi.fn(),
    calculatePayment: vi.fn(),
    recordEarning: vi.fn(),
    deleteEarning: vi.fn(),
  },
}))

const settings: Settings = {
  profile: {
    legal_name: 'Avery Photographer',
    business_name: null,
    mailing_address: '',
    email: '',
    phone: '',
    payment_instructions: '',
    default_payment_terms_days: null,
    currency: 'USD',
    default_photography_rate: null,
    default_overtime_rate: null,
    default_delivery_method: null,
    default_delivery_deadline: null,
    tax_worker_type: 'w9',
    tax_state: 'NY',
    tax_locality: 'nyc',
    tax_mctd_zone: 'zone1',
    tax_filing_status: 'single',
    tax_dependents: 0,
    tax_claimed_as_dependent: false,
    tax_other_annual_income: null,
    tax_other_social_security_wages: null,
    tax_other_federal_withheld: null,
    tax_other_state_withheld: null,
    tax_other_local_withheld: null,
    tax_other_fica_withheld: null,
  },
  output_directory: '/tmp/photo-contract/documents',
  preferences: { pdf_page_size: 'Letter' },
}

const earnings: EarningsSummary = {
  period: 'six_months',
  from_date: '2026-06-12',
  through_date: '2026-12-08',
  baseline: { taxable_income_cents: 0, net_cents: 0 },
  totals: {
    gross_cents: 100_000,
    sales_tax_cents: 0,
    expenses_cents: 3_000,
    net_cents: 97_000,
    record_count: 1,
  },
  timeline: [
    { date: '2026-06', label: 'Jun 2026', taxable_income_cents: 0, net_cents: 0 },
    { date: '2026-07', label: 'Jul 2026', taxable_income_cents: 100_000, net_cents: 97_000 },
  ],
  records: [
    {
      id: 'payment-1',
      source: 'invoice_payment',
      earned_at: '2026-07-10',
      event_date: '2026-08-15',
      description: 'Portrait session · INV-2026-001',
      reference: 'INV-2026-001',
      tax_worker_type: 'w9',
      gross_cents: 100_000,
      taxable_income_cents: 100_000,
      sales_tax_cents: 0,
      business_expenses_cents: 3_000,
      cash_expenses_cents: 3_000,
      federal_withheld_cents: 0,
      state_withheld_cents: 0,
      local_withheld_cents: 0,
      fica_withheld_cents: 0,
      tax_contribution_cents: 4_500,
      notes: 'Client approved natural retouching.',
    },
  ],
  tax_profile_ready: true,
  tax_schedule_available: true,
  tax_estimate: {
    tax_year: 2026,
    tax_state: 'NY',
    tax_state_name: 'New York',
    tax_worker_type: 'w9',
    filing_status: 'single',
    federal_income_tax_cents: 5_000,
    self_employment_tax_cents: 13_000,
    employee_fica_cents: 0,
    additional_medicare_tax_cents: 0,
    state_income_tax_cents: 4_000,
    local_income_tax_cents: 2_000,
    local_income_tax_name: 'New York City resident income tax',
    local_income_tax_applicable: true,
    nyc_school_tax_credit_cents: 50,
    mctmt_tax_cents: 0,
    mctmt_applicable: true,
    total_tax_cents: 24_000,
    federal_withheld_cents: 0,
    state_withheld_cents: 0,
    local_withheld_cents: 0,
    fica_withheld_cents: 0,
    remaining_estimate_cents: 24_000,
    recorded_net_business_income_cents: 97_000,
    recorded_w2_wages_cents: 0,
    other_annual_income_cents: 0,
    tax_dependents: 0,
  },
}

describe('EarningsPage', () => {
  afterEach(cleanup)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.earnings).mockResolvedValue(earnings)
    vi.mocked(api.settings).mockResolvedValue(settings)
    vi.mocked(api.calculatePayment).mockResolvedValue({
      gross_cents: 80_000,
      sales_tax_cents: 0,
      service_fee_cents: 2_400,
      cash_after_fee_cents: 77_600,
      federal_income_tax_cents: 6_000,
      self_employment_tax_cents: 10_000,
      employee_fica_cents: 0,
      additional_medicare_tax_cents: 0,
      state_income_tax_cents: 3_000,
      local_income_tax_cents: 700,
      local_income_tax_name: 'New York City resident income tax',
      local_income_tax_applicable: true,
      mctmt_tax_cents: 0,
      mctmt_applicable: true,
      nyc_school_tax_credit_effect_cents: 0,
      tax_reserve_cents: 19_700,
      estimated_take_home_cents: 57_900,
      tax_year: 2026,
      tax_state_name: 'New York',
      tax_worker_type: 'w9',
      filing_status: 'single',
    })
    vi.mocked(api.recordEarning).mockResolvedValue({ id: 3, earned_at: '2026-12-08' })
    vi.mocked(api.deleteEarning).mockResolvedValue(undefined)
  })

  function renderPage() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <EarningsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('changes the chart range and calculates a payment with a percentage fee', async () => {
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Earnings' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: '3 months' }))
    await waitFor(() => expect(api.earnings).toHaveBeenLastCalledWith('three_months'))

    await user.type(screen.getByLabelText('Gross payment ($)'), '800')
    await user.selectOptions(screen.getByLabelText('Payment service fee'), 'percentage')
    await user.clear(screen.getByLabelText('Fee rate (%)'))
    await user.type(screen.getByLabelText('Fee rate (%)'), '3')
    await user.click(screen.getByRole('button', { name: 'Calculate payment' }))

    await waitFor(() =>
      expect(api.calculatePayment).toHaveBeenCalledWith({
        amount: '800',
        sales_tax_amount: '0',
        service_fee_mode: 'percentage',
        service_fee_value: '3',
      }),
    )
    expect(await screen.findByText('Estimated take-home')).toBeInTheDocument()
  })

  it('records manual outside income without duplicating invoice payments', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.type(await screen.findByLabelText('Description'), 'Headshot session')
    await user.type(screen.getByLabelText('Gross income ($)'), '400')
    await user.click(screen.getByRole('button', { name: 'Save earning' }))

    await waitFor(() =>
      expect(api.recordEarning).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Headshot session',
          tax_worker_type: 'w9',
          gross_amount: '400',
        }),
      ),
    )
  })

  it('shows each earning dot with event details and its tax contribution', async () => {
    renderPage()
    const dot = await screen.findByRole('button', {
      name: /Portrait session.*Estimated tax contribution/,
    })

    fireEvent.mouseEnter(dot)

    expect(await screen.findByText('Event date: Aug 15, 2026')).toBeInTheDocument()
    expect(screen.getByText('Date received: Jul 10, 2026')).toBeInTheDocument()
    expect(screen.getByText('Amount: $1,000.00')).toBeInTheDocument()
    expect(screen.getByText('Estimated tax contribution: $45.00')).toBeInTheDocument()
    expect(screen.getByText('Notes: Client approved natural retouching.')).toBeInTheDocument()
    expect(screen.getByText('2026 tax year')).toBeInTheDocument()
    expect(screen.getByText('New York City resident income tax')).toBeInTheDocument()
  })
})
