export type Client = {
  id: number
  legal_name: string
  display_name: string | null
  mailing_address: string
  primary_contact_name: string
  primary_contact_title: string
  contact_email: string
  contact_phone: string
  notes: string
  created_at: string
  updated_at: string
}

export type LineItem = {
  id?: number
  description: string
  quantity: string
  unit: string
  unit_rate: string
  unit_rate_cents: number
  amount: string
  amount_cents: number
  category?: string
  authorization_status?: 'proposed' | 'approved' | 'rejected' | null
  authorization_date?: string | null
  authorization_reference?: string
  notes?: string
  source_booking_line_item_id?: number | null
  source_expense_id?: number | null
}

export type LineItemInput = {
  description: string
  quantity: string
  unit: string
  unit_rate: string
  category?: string
}

export type ExpenseInput = LineItemInput & {
  authorization_status: 'proposed' | 'approved' | 'rejected'
  authorization_date: string | null
  authorization_reference: string
  notes: string
}

export type Booking = {
  id: number
  booking_ref: string
  client_id: number
  client: Client
  agreement_id: number | null
  agreement_date: string | null
  event_name: string
  event_type: string
  event_date: string
  venue: string
  venue_address: string
  coverage_start: string
  coverage_end: string
  coverage_hours: string
  scope: string
  delivery_method: string
  delivery_deadline: string
  special_deliverables: string
  guaranteed_image_count: number | null
  overtime_rate: string
  overtime_rate_cents: number
  payment_terms_days: number
  exceptions: string
  status: 'draft' | 'pending' | 'finalized' | 'cancelled'
  accepted_at: string | null
  acceptance_reference: string
  line_items: LineItem[]
  additional_expenses: LineItem[]
  subtotal_cents: number
  subtotal: string
  approved_expenses_total_cents: number
  total_chargeable_cents: number
  amendments: Amendment[]
  invoices?: Array<{ id: number; invoice_ref: string; status: string; version: number }>
  created_at: string
  updated_at: string
}

export type Amendment = {
  id: number
  reference: string
  change_summary: string
  changes: Record<string, unknown>
  status: string
  written_acceptance_date: string | null
  acceptance_reference: string
}

export type Invoice = {
  id: number
  invoice_ref: string
  booking_id: number
  booking_ref: string
  client: Client
  event_name: string
  event_date: string
  version: number
  revision_of_id: number | null
  replaced_by_id: number | null
  is_current: boolean
  invoice_date: string
  due_date: string
  status: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'overdue' | 'voided'
  record_status: 'draft' | 'issued' | 'voided'
  tax_mode: 'none' | 'rate' | 'manual'
  tax_rate: string
  line_items: LineItem[]
  subtotal_cents: number
  tax_cents: number
  total_cents: number
  amount_paid_cents: number
  balance_due_cents: number
  notes: string
  payments: Payment[]
  created_at: string
  issued_at: string | null
}

export type Payment = {
  id: number
  paid_at: string
  amount_cents: number
  amount: string
  method: string
  reference: string
  notes: string
  service_fee_mode: 'none' | 'fixed' | 'percentage'
  service_fee_value: string
  service_fee_cents: number
  net_received_cents: number
}

export type Agreement = {
  id: number
  agreement_ref: string
  client_id: number
  client_name: string
  effective_date: string | null
  status: 'draft' | 'pending' | 'finalized'
  template_version: string
  legal_text_hash: string
  accepted_at: string | null
  acceptance_reference: string
}

export type ClientAgreementSummary = Pick<
  Agreement,
  'id' | 'agreement_ref' | 'effective_date' | 'status' | 'template_version' | 'acceptance_reference'
>

export type GeneratedDocument = {
  id: number
  document_type: 'agreement' | 'booking_confirmation' | 'invoice' | 'uploaded_file'
  name: string
  client_id: number | null
  client_name: string | null
  booking_id: number | null
  booking_reference: string | null
  invoice_id: number | null
  invoice_reference: string | null
  reference: string
  version: number
  status: 'draft' | 'pending' | 'final'
  created_at: string
  content_hash: string
  template_version: string
  media_type?: string | null
  size_bytes?: number | null
  related_entity_type?: 'agreement' | 'booking' | 'invoice' | null
  related_entity_id?: number | null
  related_reference?: string | null
}

export type Profile = {
  legal_name: string
  business_name: string | null
  mailing_address: string
  email: string
  phone: string
  payment_instructions: string
  default_payment_terms_days: number | null
  currency: 'USD'
  default_photography_rate: string | null
  default_overtime_rate: string | null
  default_delivery_method: string | null
  default_delivery_deadline: string | null
  tax_worker_type: 'w9' | 'w2' | null
  tax_state: string | null
  tax_locality: 'none' | 'nyc' | 'yonkers' | null
  tax_mctd_zone: 'none' | 'zone1' | 'zone2' | null
  tax_filing_status:
    | 'single'
    | 'married_joint'
    | 'married_separate'
    | 'head_of_household'
    | 'qualifying_surviving_spouse'
    | null
  tax_dependents: number
  tax_claimed_as_dependent: boolean
  tax_other_annual_income: string | null
  tax_other_social_security_wages: string | null
  tax_other_federal_withheld: string | null
  tax_other_state_withheld: string | null
  tax_other_local_withheld: string | null
  tax_other_fica_withheld: string | null
}

export type TaxState = { code: string; name: string; wage_income_tax: boolean }
export type EarningsPeriod = 'last_month' | 'three_months' | 'six_months' | 'year' | 'ytd'
export type EarningRecord = {
  id: string
  source: 'invoice_payment' | 'manual'
  earned_at: string
  event_date: string | null
  description: string
  reference: string
  tax_worker_type: 'w9' | 'w2' | null
  gross_cents: number
  taxable_income_cents: number
  sales_tax_cents: number
  business_expenses_cents: number
  cash_expenses_cents: number
  federal_withheld_cents: number
  state_withheld_cents: number
  local_withheld_cents: number
  fica_withheld_cents: number
  tax_contribution_cents: number
  notes: string
}
export type TaxEstimate = {
  tax_year: number
  tax_state: string
  tax_state_name: string
  tax_worker_type: 'w9' | 'w2'
  filing_status: string
  federal_income_tax_cents: number
  self_employment_tax_cents: number
  employee_fica_cents: number
  additional_medicare_tax_cents: number
  state_income_tax_cents: number
  local_income_tax_cents: number
  local_income_tax_name: string
  local_income_tax_applicable: boolean
  nyc_school_tax_credit_cents: number
  mctmt_tax_cents: number
  mctmt_applicable: boolean
  total_tax_cents: number
  federal_withheld_cents: number
  state_withheld_cents: number
  local_withheld_cents: number
  fica_withheld_cents: number
  remaining_estimate_cents: number
  recorded_net_business_income_cents: number
  recorded_w2_wages_cents: number
  other_annual_income_cents: number
  tax_dependents: number
}
export type EarningsSummary = {
  period: EarningsPeriod
  from_date: string
  through_date: string
  baseline: {
    taxable_income_cents: number
    net_cents: number
  }
  totals: {
    gross_cents: number
    sales_tax_cents: number
    expenses_cents: number
    net_cents: number
    record_count: number
  }
  timeline: Array<{
    date: string
    label: string
    taxable_income_cents: number
    net_cents: number
  }>
  records: EarningRecord[]
  tax_estimate: TaxEstimate | null
  tax_profile_ready: boolean
  tax_schedule_available: boolean
}
export type PaymentCalculation = {
  gross_cents: number
  sales_tax_cents: number
  service_fee_cents: number
  cash_after_fee_cents: number
  federal_income_tax_cents: number
  self_employment_tax_cents: number
  employee_fica_cents: number
  additional_medicare_tax_cents: number
  state_income_tax_cents: number
  local_income_tax_cents: number
  local_income_tax_name: string
  local_income_tax_applicable: boolean
  mctmt_tax_cents: number
  mctmt_applicable: boolean
  nyc_school_tax_credit_effect_cents: number
  tax_reserve_cents: number
  estimated_take_home_cents: number
  tax_year: number
  tax_state_name: string
  tax_worker_type: 'w9' | 'w2'
  filing_status: string
}

export type Settings = {
  profile: Profile
  output_directory: string
  preferences: { pdf_page_size: string }
}

export type AgreementTemplate = {
  content: string
  template_version: string
  content_hash: string
  source: 'bundled' | 'custom'
  updated_at: string | null
}

export type DataResetResult = {
  local_files_cleared: boolean
  database_compacted: boolean
  logs_cleared: boolean
  reference_sequences_retained: boolean
}

export type Dashboard = {
  active_bookings: number
  upcoming_assignments: Array<{
    id: number
    booking_ref: string
    event_name: string
    event_date: string
    client_name: string
    status: string
  }>
  draft_invoices: number
  outstanding_invoices: number
  outstanding_balance_cents: number
  recent_clients: Array<{ id: number; legal_name: string; display_name: string | null }>
  recent_documents: Array<{
    id: number
    document_type: string
    reference: string
    version: number
    created_at: string
    status: string
  }>
}

export type DocumentRequest = {
  document_type: GeneratedDocument['document_type']
  entity_id: number
}

export type BookingPayload = Omit<
  Booking,
  | 'id'
  | 'booking_ref'
  | 'client'
  | 'agreement_date'
  | 'status'
  | 'accepted_at'
  | 'acceptance_reference'
  | 'subtotal_cents'
  | 'subtotal'
  | 'amendments'
  | 'invoices'
  | 'created_at'
  | 'updated_at'
  | 'overtime_rate_cents'
  | 'line_items'
  | 'additional_expenses'
> & {
  line_items: LineItemInput[]
  additional_expenses: ExpenseInput[]
}

export type InvoicePayload = {
  booking_id: number
  invoice_date: string
  due_date: string
  tax_mode: 'none' | 'rate' | 'manual'
  tax_rate: string
  manual_tax: string
  notes: string
  line_items: Array<{
    source_booking_line_item_id: number | null
    source_expense_id: number | null
    description: string
    quantity: string
    unit: string
    unit_rate: string
  }>
}
