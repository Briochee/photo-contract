import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { ErrorMessage, FieldError, Loading, PageHeader, Panel } from '../components/common/Ui'
import { api } from '../services/api'
import { earningRecordSchema, paymentCalculatorSchema } from '../schemas'
import type { EarningsPeriod, EarningsSummary } from '../types'
import { dateLabel, money } from '../utils/format'
import styles from './EarningsPage.module.css'

type CalculatorInput = z.input<typeof paymentCalculatorSchema>
type CalculatorValues = z.output<typeof paymentCalculatorSchema>
type RecordInput = z.input<typeof earningRecordSchema>
type RecordValues = z.output<typeof earningRecordSchema>

const periods: Array<{ value: EarningsPeriod; label: string }> = [
  { value: 'last_month', label: 'Last month' },
  { value: 'three_months', label: '3 months' },
  { value: 'six_months', label: '6 months' },
  { value: 'year', label: 'Year' },
  { value: 'ytd', label: 'YTD' },
]

function todayLocal() {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
}

export function EarningsPage() {
  const queryClient = useQueryClient()
  const [period, setPeriod] = useState<EarningsPeriod>('six_months')
  const earnings = useQuery({ queryKey: ['earnings', period], queryFn: () => api.earnings(period) })
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings })
  const profile = settings.data?.profile
  const calculatorForm = useForm<CalculatorInput, unknown, CalculatorValues>({
    resolver: zodResolver(paymentCalculatorSchema),
    defaultValues: {
      amount: '',
      sales_tax_amount: '0',
      service_fee_mode: 'none',
      service_fee_value: '0',
    },
  })
  const recordForm = useForm<RecordInput, unknown, RecordValues>({
    resolver: zodResolver(earningRecordSchema),
    defaultValues: {
      earned_at: todayLocal(),
      description: '',
      tax_worker_type: 'w9',
      gross_amount: '',
      business_expenses: '0',
      federal_withheld: '0',
      state_withheld: '0',
      local_withheld: '0',
      fica_withheld: '0',
      notes: '',
    },
  })

  useEffect(() => {
    if (profile?.tax_worker_type && !recordForm.formState.isDirty) {
      recordForm.setValue('tax_worker_type', profile.tax_worker_type, { shouldDirty: false })
    }
  }, [profile?.tax_worker_type, recordForm])

  const calculator = useMutation({
    mutationFn: (values: CalculatorValues) => api.calculatePayment(values),
  })
  const record = useMutation({
    mutationFn: (values: RecordValues) => api.recordEarning(values),
    onSuccess: async () => {
      recordForm.reset({
        earned_at: todayLocal(),
        description: '',
        tax_worker_type: profile?.tax_worker_type ?? 'w9',
        gross_amount: '',
        business_expenses: '0',
        federal_withheld: '0',
        state_withheld: '0',
        local_withheld: '0',
        fica_withheld: '0',
        notes: '',
      })
      await queryClient.invalidateQueries({ queryKey: ['earnings'] })
    },
  })
  const deleteRecord = useMutation({
    mutationFn: api.deleteEarning,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['earnings'] }),
  })

  const isTaxReady = earnings.data?.tax_profile_ready ?? false
  const isTaxScheduleAvailable = earnings.data?.tax_schedule_available ?? false
  const feeMode = useWatch({ control: calculatorForm.control, name: 'service_fee_mode' })
  const recordType = useWatch({ control: recordForm.control, name: 'tax_worker_type' })

  const confirmDelete = (id: string, description: string) => {
    const numericId = Number(id.replace('earning-', ''))
    if (window.confirm(`Delete the manual earning “${description}”? This cannot be undone.`)) {
      deleteRecord.mutate(numericId)
    }
  }

  const submitRecord = recordForm.handleSubmit((values) => record.mutate(values))
  const submitCalculation = calculatorForm.handleSubmit((values) => calculator.mutate(values))

  return (
    <>
      <PageHeader
        eyebrow="Studio / Income and tax planning"
        title="Earnings"
        description="Track received payments, record income from outside invoices, and estimate a tax reserve for your next payment."
        action={
          !isTaxReady ? (
            <Link className="button" to="/settings">
              Set up tax profile
            </Link>
          ) : undefined
        }
      />
      <div className="stack">
        <ErrorMessage error={earnings.error || settings.error || deleteRecord.error} />
        {earnings.isLoading && <Loading />}
        {earnings.data && (
          <>
            <Panel>
              <div className={styles.rangeBar}>
                <div>
                  <h2 className={styles.sectionTitle}>Income received</h2>
                  <p className={styles.periodLabel}>
                    {dateLabel(earnings.data.from_date)} – {dateLabel(earnings.data.through_date)}
                  </p>
                </div>
                <div className={styles.periods} aria-label="Earnings chart date range">
                  {periods.map((option) => (
                    <button
                      key={option.value}
                      className={`${styles.periodButton} ${period === option.value ? styles.periodButtonActive : ''}`}
                      type="button"
                      aria-pressed={period === option.value}
                      onClick={() => setPeriod(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className={styles.totals}>
                <div>
                  <span className="meta-label">Gross received</span>
                  <strong>{money(earnings.data.totals.gross_cents)}</strong>
                </div>
                <div>
                  <span className="meta-label">Sales tax collected</span>
                  <strong>{money(earnings.data.totals.sales_tax_cents)}</strong>
                </div>
                <div>
                  <span className="meta-label">Fees and expenses</span>
                  <strong>{money(earnings.data.totals.expenses_cents)}</strong>
                </div>
                <div>
                  <span className="meta-label">Net earnings before income tax</span>
                  <strong>{money(earnings.data.totals.net_cents)}</strong>
                </div>
              </div>
              <EarningsChart data={earnings.data} />
            </Panel>

            {earnings.data.tax_estimate ? (
              <Panel>
                <div className={styles.rangeBar}>
                  <div>
                    <span className="eyebrow">Tax year {earnings.data.tax_estimate.tax_year}</span>
                    <h2 className={styles.sectionTitle}>Estimated tax breakdown</h2>
                    <p className={styles.periodLabel}>
                      {earnings.data.tax_estimate.tax_state_name} ·{' '}
                      {earnings.data.tax_estimate.tax_worker_type === 'w9'
                        ? 'Independent contractor (W-9)'
                        : 'Employee (W-2)'}
                    </p>
                  </div>
                  <Link to="/settings">Edit tax assumptions</Link>
                </div>
                <div className={styles.taxYearBanner}>
                  <strong>{earnings.data.tax_estimate.tax_year} tax year</strong>
                  <span>
                    Federal · {earnings.data.tax_estimate.tax_state_name} state
                    {earnings.data.tax_estimate.nyc_school_tax_credit_cents > 0
                      ? ' (NYC school tax credit included)'
                      : ''}
                    {earnings.data.tax_estimate.local_income_tax_applicable
                      ? ` · ${earnings.data.tax_estimate.local_income_tax_name}`
                      : ''}
                    {earnings.data.tax_estimate.mctmt_applicable ? ' · MCTMT' : ''}
                  </span>
                </div>
                <div className={styles.taxGrid}>
                  <TaxValue
                    label="Federal income tax"
                    cents={earnings.data.tax_estimate.federal_income_tax_cents}
                  />
                  {earnings.data.tax_estimate.tax_worker_type === 'w9' ? (
                    <TaxValue
                      label="Self-employment tax"
                      cents={earnings.data.tax_estimate.self_employment_tax_cents}
                    />
                  ) : (
                    <TaxValue
                      label="Employee Social Security and Medicare"
                      cents={earnings.data.tax_estimate.employee_fica_cents}
                    />
                  )}
                  {earnings.data.tax_estimate.additional_medicare_tax_cents > 0 && (
                    <TaxValue
                      label="Additional Medicare tax"
                      cents={earnings.data.tax_estimate.additional_medicare_tax_cents}
                    />
                  )}
                  <TaxValue
                    label={`${earnings.data.tax_estimate.tax_state_name} state income tax`}
                    cents={earnings.data.tax_estimate.state_income_tax_cents}
                  />
                  {earnings.data.tax_estimate.local_income_tax_applicable && (
                    <TaxValue
                      label={earnings.data.tax_estimate.local_income_tax_name}
                      cents={earnings.data.tax_estimate.local_income_tax_cents}
                    />
                  )}
                  {earnings.data.tax_estimate.mctmt_applicable && (
                    <TaxValue
                      label="Metropolitan Commuter Transportation Mobility Tax"
                      cents={earnings.data.tax_estimate.mctmt_tax_cents}
                    />
                  )}
                  {earnings.data.tax_estimate.nyc_school_tax_credit_cents > 0 && (
                    <TaxValue
                      label="NYC school tax credits"
                      cents={-earnings.data.tax_estimate.nyc_school_tax_credit_cents}
                    />
                  )}
                  <TaxValue
                    label="Total estimated tax"
                    cents={earnings.data.tax_estimate.total_tax_cents}
                    strong
                  />
                  <TaxValue
                    label="Estimated remaining"
                    cents={earnings.data.tax_estimate.remaining_estimate_cents}
                    strong
                  />
                </div>
                <p className={styles.taxNote}>
                  Estimate uses income recorded for tax year {earnings.data.tax_estimate.tax_year}
                  and outside income and payments entered in Settings. It does not project future
                  income. New York estimates include State income tax and, when selected, NYC or
                  Yonkers resident tax and self-employment MCTMT. Sales tax collected on invoices is
                  excluded from taxable earnings. These are planning estimates; credits, itemized
                  deductions, NY high-income adjustments, other local taxes, and other tax
                  situations may change your result. Update Contract Studio when new tax-year
                  schedules are available.
                </p>
              </Panel>
            ) : isTaxReady && !isTaxScheduleAvailable ? (
              <Panel>
                <div className={styles.rangeBar}>
                  <div>
                    <h2 className={styles.sectionTitle}>Tax tables need an update</h2>
                    <p className={styles.periodLabel}>
                      Earnings tracking remains available, but this release has tax schedules for
                      2026 only. Update Contract Studio before using tax estimates for this year.
                    </p>
                  </div>
                </div>
              </Panel>
            ) : (
              <Panel>
                <div className={styles.rangeBar}>
                  <div>
                    <h2 className={styles.sectionTitle}>Set up your tax estimate</h2>
                    <p className={styles.periodLabel}>
                      Add your tax classification, state, and filing status in Settings.
                    </p>
                  </div>
                  <Link className="button" to="/settings">
                    Open tax settings
                  </Link>
                </div>
              </Panel>
            )}

            <Panel>
              <div className={styles.rangeBar}>
                <div>
                  <h2 className={styles.sectionTitle}>
                    {earnings.data.tax_estimate?.tax_year ?? new Date().getFullYear()} payment
                    calculator
                  </h2>
                  <p className={styles.periodLabel}>
                    Estimate a reserve before you record or spend a payment.
                  </p>
                </div>
                <span className="eyebrow">Based on current year records</span>
              </div>
              <form className={styles.calculatorForm} onSubmit={submitCalculation}>
                <div className="field">
                  <label htmlFor="calc-amount">Gross payment ($)</label>
                  <input
                    id="calc-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    {...calculatorForm.register('amount')}
                  />
                  {calculatorForm.formState.errors.amount && (
                    <FieldError>{calculatorForm.formState.errors.amount.message}</FieldError>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="calc-sales-tax">Sales tax included ($)</label>
                  <input
                    id="calc-sales-tax"
                    type="number"
                    min="0"
                    step="0.01"
                    {...calculatorForm.register('sales_tax_amount')}
                  />
                  {calculatorForm.formState.errors.sales_tax_amount && (
                    <FieldError>
                      {calculatorForm.formState.errors.sales_tax_amount.message}
                    </FieldError>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="calc-fee-mode">Payment service fee</label>
                  <select id="calc-fee-mode" {...calculatorForm.register('service_fee_mode')}>
                    <option value="none">No service fee</option>
                    <option value="fixed">Exact amount</option>
                    <option value="percentage">Percentage</option>
                  </select>
                </div>
                {feeMode !== 'none' && (
                  <div className="field">
                    <label htmlFor="calc-fee-value">
                      {feeMode === 'percentage' ? 'Fee rate (%)' : 'Fee amount ($)'}
                    </label>
                    <input
                      id="calc-fee-value"
                      type="number"
                      min="0"
                      max={feeMode === 'percentage' ? '100' : undefined}
                      step="0.01"
                      {...calculatorForm.register('service_fee_value')}
                    />
                    {calculatorForm.formState.errors.service_fee_value && (
                      <FieldError>
                        {calculatorForm.formState.errors.service_fee_value.message}
                      </FieldError>
                    )}
                  </div>
                )}
                <div className={styles.calculatorAction}>
                  <button
                    className="button button--primary"
                    disabled={!isTaxReady || !isTaxScheduleAvailable || calculator.isPending}
                  >
                    {calculator.isPending ? 'Calculating…' : 'Calculate payment'}
                  </button>
                </div>
              </form>
              <ErrorMessage error={calculator.error} />
              {calculator.data && (
                <div className={styles.calculation} aria-live="polite">
                  <div>
                    <span>Gross payment</span>
                    <strong>{money(calculator.data.gross_cents)}</strong>
                  </div>
                  <div>
                    <span>Sales tax included</span>
                    <strong>− {money(calculator.data.sales_tax_cents)}</strong>
                  </div>
                  <div>
                    <span>Service fee</span>
                    <strong>− {money(calculator.data.service_fee_cents)}</strong>
                  </div>
                  <div>
                    <span>Estimated federal reserve</span>
                    <strong>
                      {money(
                        calculator.data.federal_income_tax_cents +
                          calculator.data.self_employment_tax_cents +
                          calculator.data.employee_fica_cents,
                      )}
                    </strong>
                  </div>
                  {calculator.data.additional_medicare_tax_cents > 0 && (
                    <div>
                      <span>Estimated Additional Medicare tax</span>
                      <strong>{money(calculator.data.additional_medicare_tax_cents)}</strong>
                    </div>
                  )}
                  <div>
                    <span>
                      Estimated {calculator.data.tax_state_name} state reserve
                    </span>
                    <strong>{money(calculator.data.state_income_tax_cents)}</strong>
                  </div>
                  {calculator.data.local_income_tax_applicable && (
                    <div>
                      <span>{calculator.data.local_income_tax_name}</span>
                      <strong>{money(calculator.data.local_income_tax_cents)}</strong>
                    </div>
                  )}
                  {calculator.data.mctmt_applicable && (
                    <div>
                      <span>Metropolitan Commuter Transportation Mobility Tax</span>
                      <strong>{money(calculator.data.mctmt_tax_cents)}</strong>
                    </div>
                  )}
                  {calculator.data.nyc_school_tax_credit_effect_cents !== 0 && (
                    <div>
                      <span>NYC school tax credit impact</span>
                      <strong>
                        {money(calculator.data.nyc_school_tax_credit_effect_cents)}
                      </strong>
                    </div>
                  )}
                  <div className={styles.calculationTotal}>
                    <span>Suggested total tax reserve</span>
                    <strong>{money(calculator.data.tax_reserve_cents)}</strong>
                  </div>
                  <div className={styles.calculationTotal}>
                    <span>Estimated take-home</span>
                    <strong>{money(calculator.data.estimated_take_home_cents)}</strong>
                  </div>
                </div>
              )}
              <p className={styles.taxNote}>
                This estimates additional federal, state, and applicable local tax on this payment
                after income already recorded for the selected tax year. It is not a bill or filing
                calculation. Update the income assumptions in Settings for work and taxes recorded
                outside Contract Studio.
                {calculator.data?.tax_worker_type === 'w2'
                  ? ' W-2 payroll withholding on this specific paycheck is not included, so actual paycheck take-home may differ.'
                  : ''}
              </p>
            </Panel>

            <Panel>
              <div className={styles.rangeBar}>
                <div>
                  <h2 className={styles.sectionTitle}>Record outside income</h2>
                  <p className={styles.periodLabel}>
                    Invoice payments are added automatically. Use this form for other work and tax
                    payments.
                  </p>
                </div>
              </div>
              <form className={styles.recordForm} onSubmit={submitRecord}>
                <div className="field">
                  <label htmlFor="earning-date">Date received</label>
                  <input
                    id="earning-date"
                    type="date"
                    max={todayLocal()}
                    {...recordForm.register('earned_at')}
                  />
                  {recordForm.formState.errors.earned_at && (
                    <FieldError>{recordForm.formState.errors.earned_at.message}</FieldError>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="earning-description">Description</label>
                  <input id="earning-description" {...recordForm.register('description')} />
                  {recordForm.formState.errors.description && (
                    <FieldError>{recordForm.formState.errors.description.message}</FieldError>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="earning-tax-type">Tax classification</label>
                  <select id="earning-tax-type" {...recordForm.register('tax_worker_type')}>
                    <option value="w9">Independent contractor (W-9)</option>
                    <option value="w2">Employee (W-2)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="earning-gross">Gross income ($)</label>
                  <input
                    id="earning-gross"
                    type="number"
                    min="0.01"
                    step="0.01"
                    {...recordForm.register('gross_amount')}
                  />
                  {recordForm.formState.errors.gross_amount && (
                    <FieldError>{recordForm.formState.errors.gross_amount.message}</FieldError>
                  )}
                </div>
                {recordType === 'w9' && (
                  <div className="field">
                    <label htmlFor="earning-expenses">Business expenses ($)</label>
                    <input
                      id="earning-expenses"
                      type="number"
                      min="0"
                      step="0.01"
                      {...recordForm.register('business_expenses')}
                    />
                    {recordForm.formState.errors.business_expenses && (
                      <FieldError>
                        {recordForm.formState.errors.business_expenses.message}
                      </FieldError>
                    )}
                  </div>
                )}
                <div className="field">
                  <label htmlFor="earning-federal">Federal taxes paid / withheld ($)</label>
                  <input
                    id="earning-federal"
                    type="number"
                    min="0"
                    step="0.01"
                    {...recordForm.register('federal_withheld')}
                  />
                </div>
                <div className="field">
                  <label htmlFor="earning-state">State taxes paid / withheld ($)</label>
                  <input
                    id="earning-state"
                    type="number"
                    min="0"
                    step="0.01"
                    {...recordForm.register('state_withheld')}
                  />
                </div>
                <div className="field">
                  <label htmlFor="earning-local">Local taxes paid / withheld ($)</label>
                  <input
                    id="earning-local"
                    type="number"
                    min="0"
                    step="0.01"
                    {...recordForm.register('local_withheld')}
                  />
                </div>
                <div className="field">
                  <label htmlFor="earning-fica">Social Security / Medicare paid ($)</label>
                  <input
                    id="earning-fica"
                    type="number"
                    min="0"
                    step="0.01"
                    {...recordForm.register('fica_withheld')}
                  />
                </div>
                <div className={`field ${styles.recordWide}`}>
                  <label htmlFor="earning-notes">Notes (optional)</label>
                  <textarea id="earning-notes" rows={2} {...recordForm.register('notes')} />
                </div>
                <div className={styles.recordAction}>
                  <button className="button button--primary" disabled={record.isPending}>
                    {record.isPending ? 'Saving…' : 'Save earning'}
                  </button>
                </div>
                <div className={styles.recordWide}>
                  <ErrorMessage error={record.error} />
                </div>
              </form>
            </Panel>

            <Panel>
              <div className={styles.rangeBar}>
                <div>
                  <h2 className={styles.sectionTitle}>Earnings history</h2>
                  <p className={styles.periodLabel}>
                    {earnings.data.totals.record_count} records in the selected range. Net earnings
                    exclude collected sales tax and subtract recorded fees and expenses.
                  </p>
                </div>
              </div>
              {earnings.data.records.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Source / description</th>
                        <th>Type</th>
                        <th className="numeric">Gross received</th>
                        <th className="numeric">Sales tax</th>
                        <th className="numeric">Fees / expenses</th>
                        <th className="numeric">Net earnings</th>
                        <th className="actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...earnings.data.records].reverse().map((row) => (
                        <tr key={row.id}>
                          <td>{dateLabel(row.earned_at)}</td>
                          <td>
                            <strong>{row.description}</strong>
                            <small className="table-subline">
                              {row.source === 'invoice_payment'
                                ? 'Invoice payment'
                                : 'Manual record'}
                              {row.reference ? ` · ${row.reference}` : ''}
                            </small>
                          </td>
                          <td>{row.tax_worker_type?.toUpperCase() ?? 'Unclassified'}</td>
                          <td className="numeric">{money(row.gross_cents)}</td>
                          <td className="numeric">{money(row.sales_tax_cents)}</td>
                          <td className="numeric">{money(row.cash_expenses_cents)}</td>
                          <td className="numeric">
                            {money(row.taxable_income_cents - row.cash_expenses_cents)}
                          </td>
                          <td className="actions">
                            {row.source === 'manual' ? (
                              <button
                                type="button"
                                className="text-button text-button--danger"
                                disabled={deleteRecord.isPending}
                                onClick={() => confirmDelete(row.id, row.description)}
                              >
                                Delete
                              </button>
                            ) : (
                              <span className="muted">From invoice</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className={styles.emptyState}>
                  No income recorded in this period. Invoice payments will appear here when
                  recorded; add other income above.
                </p>
              )}
            </Panel>
          </>
        )}
      </div>
    </>
  )
}

function TaxValue({
  label,
  cents,
  strong = false,
}: {
  label: string
  cents: number
  strong?: boolean
}) {
  return (
    <div className={`${styles.taxValue} ${strong ? styles.taxValueStrong : ''}`}>
      <span>{label}</span>
      <strong>{money(cents)}</strong>
    </div>
  )
}

function EarningsChart({ data }: { data: EarningsSummary }) {
  const [activeRecord, setActiveRecord] = useState<string | null>(null)
  const geometry = useMemo(() => {
    const timeline = data.timeline
    const width = 800
    const height = 270
    const left = 62
    const right = 18
    const top = 18
    const bottom = 42
    const plotWidth = width - left - right
    const plotHeight = height - top - bottom
    const max = Math.max(
      ...data.records.flatMap((record) => [
        record.taxable_income_cents,
        record.taxable_income_cents - record.cash_expenses_cents,
      ]),
      data.baseline.taxable_income_cents,
      data.baseline.net_cents,
      100,
    )
    const x = (index: number) =>
      left +
      (timeline.length > 1 ? (index / (timeline.length - 1)) * plotWidth : plotWidth / 2)
    const y = (value: number) => top + plotHeight - (value / max) * plotHeight
    const rangeStart = Date.parse(`${data.from_date}T00:00:00Z`)
    const rangeEnd = Date.parse(`${data.through_date}T00:00:00Z`)
    const rangeLength = Math.max(rangeEnd - rangeStart, 1)
    const dateX = (value: string) => {
      const timestamp = Date.parse(`${value}T00:00:00Z`)
      const fraction = Math.max(0, Math.min(1, (timestamp - rangeStart) / rangeLength))
      return left + fraction * plotWidth
    }
    const recordPoints = data.records
      .map((record) => {
        const eventDateIsInRange =
          record.event_date !== null &&
          record.event_date >= data.from_date &&
          record.event_date <= data.through_date
        const date = eventDateIsInRange ? record.event_date! : record.earned_at
        const taxableIncome = record.taxable_income_cents
        return {
          record,
          date,
          x: dateX(date),
          grossY: y(taxableIncome),
          netY: y(taxableIncome - record.cash_expenses_cents),
        }
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.record.id.localeCompare(b.record.id))
    const baselinePoint = {
      x: left,
      grossY: y(data.baseline.taxable_income_cents),
      netY: y(data.baseline.net_cents),
    }
    const linePoints = recordPoints.length
      ? [baselinePoint, ...recordPoints]
      : [baselinePoint, { ...baselinePoint, x: left + plotWidth }]
    const gross = linePoints.map(({ x, grossY }) => `${x},${grossY}`).join(' ')
    const net = linePoints.map(({ x, netY }) => `${x},${netY}`).join(' ')
    const labels = [
      ...new Set([
        0,
        Math.floor((timeline.length - 1) / 4),
        Math.floor((timeline.length - 1) / 2),
        Math.floor((3 * (timeline.length - 1)) / 4),
        timeline.length - 1,
      ]),
    ]
      .filter((index) => index >= 0 && index < timeline.length)
      .map((index) => ({ x: x(index), label: timeline.at(index)?.label ?? '' }))
    return {
      width,
      height,
      left,
      right,
      top,
      bottom,
      plotWidth,
      plotHeight,
      max,
      gross,
      net,
      labels,
      recordPoints,
    }
  }, [data.baseline, data.from_date, data.records, data.through_date, data.timeline])

  const gridValues = [geometry.max, geometry.max / 2, 0]
  return (
    <figure className={styles.chartFigure}>
      <div className={styles.legend} aria-hidden="true">
        <span>
          <i className={styles.legendGross} /> Earnings (excluding sales tax)
        </span>
        <span>
          <i className={styles.legendNet} /> After fees and expenses
        </span>
        <span>
          <i className={styles.legendEvent} /> Event / other income
        </span>
      </div>
      <div className={styles.chartScroll}>
        <svg
          className={styles.chart}
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          role="group"
          aria-label={`Earnings excluding sales tax and after fees from ${dateLabel(data.from_date)} to ${dateLabel(data.through_date)}`}
        >
          <title>Earnings over time</title>
          <desc>
            Lines begin at the selected range using the prior period's last recorded income, or zero
            when there is no earlier record, then connect records in date order. Each dot marks a
            recorded invoice payment or other income. Earnings exclude collected sales tax, and the
            second line subtracts recorded fees and expenses.
          </desc>
          {gridValues.map((value, index) => {
            const y = geometry.top + geometry.plotHeight * (index / 2)
            return (
              <g key={index}>
                <line
                  x1={geometry.left}
                  x2={geometry.width - geometry.right}
                  y1={y}
                  y2={y}
                  className={styles.gridLine}
                />
                <text x={geometry.left - 8} y={y + 4} textAnchor="end" className={styles.axisLabel}>
                  {money(Math.round(value))}
                </text>
              </g>
            )
          })}
          <polyline points={geometry.gross} className={styles.grossLine} />
          <polyline points={geometry.net} className={styles.netLine} />
          {geometry.recordPoints.map(({ record, x, grossY }) => {
            const showOnLeft = x > geometry.width * 0.62
            const showAbove = grossY > geometry.top + 115
            const tooltipX = showOnLeft ? x - 252 : x + 12
            const tooltipY = showAbove ? grossY - 126 : grossY + 12
            const eventDate = record.event_date ? dateLabel(record.event_date) : null
            const receivedDate = dateLabel(record.earned_at)
            const taxContribution = !data.tax_estimate
              ? data.tax_schedule_available
                ? 'Not estimated until the tax profile is complete'
                : `Unavailable: ${new Date().getFullYear()} tax schedules are not included`
              : record.earned_at.slice(0, 4) === String(data.tax_estimate.tax_year)
                ? money(record.tax_contribution_cents)
                : `Outside the ${data.tax_estimate.tax_year} tax year`
            const description = [
              record.description,
              record.source === 'invoice_payment' ? 'Invoice payment' : 'Other income',
              `Amount: ${money(record.gross_cents)}`,
              `Date: ${eventDate ? `${eventDate} (event), received ${receivedDate}` : receivedDate}`,
              `Estimated tax contribution: ${taxContribution}`,
              record.notes ? `Notes: ${record.notes}` : '',
            ]
              .filter(Boolean)
              .join('. ')
            return (
              <g
                key={record.id}
                onMouseEnter={() => setActiveRecord(record.id)}
                onMouseLeave={() => setActiveRecord(null)}
                onFocus={() => setActiveRecord(record.id)}
                onBlur={() => setActiveRecord(null)}
              >
                <circle
                  cx={x}
                  cy={grossY}
                  r="6"
                  className={styles.eventPoint}
                  tabIndex={0}
                  role="button"
                  aria-label={description}
                >
                  <title>{description}</title>
                </circle>
                {activeRecord === record.id && (
                  <foreignObject
                    x={tooltipX}
                    y={tooltipY}
                    width="240"
                    height="122"
                    className={styles.tooltipObject}
                    aria-hidden="true"
                  >
                    <div className={styles.chartTooltip}>
                      <strong>{record.description}</strong>
                      <span>
                        {record.source === 'invoice_payment' ? 'Invoice payment' : 'Other income'}
                      </span>
                      {eventDate && <span>Event date: {eventDate}</span>}
                      <span>Date received: {receivedDate}</span>
                      <span>Amount: {money(record.gross_cents)}</span>
                      <span>Estimated tax contribution: {taxContribution}</span>
                      {record.notes && <p>Notes: {record.notes}</p>}
                    </div>
                  </foreignObject>
                )}
              </g>
            )
          })}
          {geometry.labels.map((item, index) => (
            <text
              key={`${item.label}-${index}`}
              x={item.x}
              y={geometry.height - 12}
              textAnchor="middle"
              className={styles.axisLabel}
            >
              {item.label}
            </text>
          ))}
        </svg>
      </div>
      <figcaption>
        Lines start at the selected range from the previous period's last recorded income (or zero
        when there is none) and connect records in date order; dots appear only for recorded invoice
        payments and other income. Invoice payments use an event date when it falls in the selected
        period and otherwise use the received date. Focus or hover over a dot for its details. Tax
        contribution shows the estimated change in total tax if that record were removed, so amounts
        are not additive.
      </figcaption>
    </figure>
  )
}
