import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ErrorMessage,
  EmptyState,
  Loading,
  PageHeader,
  Panel,
  Status,
} from '../components/common/Ui'
import { api } from '../services/api'
import type { GeneratedDocument } from '../types'
import { dateLabel } from '../utils/format'

type DocumentRow = {
  kind: 'document'
  document: GeneratedDocument
  isSignedCopy: boolean
  isRelatedUpload: boolean
  contextOnly: boolean
  finalizedBySignedCopy: boolean
  parentName: string | null
}

type DocumentGroupRow = {
  kind: 'group'
  id: string
  label: string
  parentType: string | null
}
type DocumentLibraryRow = DocumentRow | DocumentGroupRow

const relatedDocumentTypes = {
  agreement: 'agreement',
  booking: 'booking_confirmation',
  invoice: 'invoice',
} as const

function relatedDocumentPath(document: GeneratedDocument): string | null {
  const id = document.related_entity_id
  if (!document.related_entity_type || !id) return null
  if (document.related_entity_type === 'agreement') {
    return document.client_id ? `/clients/${document.client_id}` : null
  }
  return `/${document.related_entity_type === 'booking' ? 'bookings' : 'invoices'}/${id}`
}

function documentLibraryRows(documents: GeneratedDocument[], kind: string): DocumentLibraryRow[] {
  const ordered = [...documents].sort((left, right) => {
    const dateDifference = Date.parse(right.created_at) - Date.parse(left.created_at)
    return dateDifference || right.version - left.version
  })
  const signedCopies = new Map<number, GeneratedDocument[]>()
  const attachedFiles = new Map<number, GeneratedDocument[]>()
  const childIds = new Set<number>()
  const unattachedFiles = new Map<
    string,
    { label: string; parentType: string | null; files: GeneratedDocument[] }
  >()

  for (const signedCopy of ordered) {
    if (
      signedCopy.template_version !== 'signed-pdf-upload' ||
      !['agreement', 'booking_confirmation'].includes(signedCopy.document_type)
    ) {
      continue
    }
    const parent = ordered
      .filter(
        (candidate) =>
          candidate.document_type === signedCopy.document_type &&
          candidate.reference === signedCopy.reference &&
          candidate.template_version !== 'signed-pdf-upload' &&
          candidate.version < signedCopy.version,
      )
      .reduce<GeneratedDocument | null>(
        (latest, candidate) => (!latest || candidate.version > latest.version ? candidate : latest),
        null,
      )
    if (!parent) continue
    signedCopies.set(parent.id, [...(signedCopies.get(parent.id) ?? []), signedCopy])
    childIds.add(signedCopy.id)
  }

  for (const file of ordered.filter((document) => document.document_type === 'uploaded_file')) {
    const relatedType = file.related_entity_type
    const reference = file.related_reference
    const parentType = relatedType ? relatedDocumentTypes[relatedType] : undefined
    const parent =
      parentType && reference
        ? ordered
            .filter(
              (candidate) =>
                candidate.document_type === parentType &&
                candidate.reference === reference &&
                candidate.template_version !== 'signed-pdf-upload',
            )
            .reduce<GeneratedDocument | null>(
              (latest, candidate) =>
                !latest || candidate.version > latest.version ? candidate : latest,
              null,
            )
        : null
    if (parent) {
      attachedFiles.set(parent.id, [...(attachedFiles.get(parent.id) ?? []), file])
      childIds.add(file.id)
      continue
    }

    const groupId = reference
      ? `related:${relatedType ?? 'unknown'}:${file.related_entity_id ?? reference}`
      : 'reference-uploads'
    const groupLabel = reference ? `Related uploads · ${reference}` : 'Reference uploads'
    const group = unattachedFiles.get(groupId) ?? {
      label: groupLabel,
      parentType: parentType ?? null,
      files: [],
    }
    group.files.push(file)
    unattachedFiles.set(groupId, group)
    childIds.add(file.id)
  }

  const rows: DocumentLibraryRow[] = []
  for (const document of ordered) {
    if (document.document_type === 'uploaded_file' || childIds.has(document.id)) continue
    const relatedUploads = attachedFiles.get(document.id) ?? []
    if (kind !== 'all' && kind !== 'uploaded_file' && document.document_type !== kind) continue
    if (kind === 'uploaded_file' && relatedUploads.length === 0) continue

    const copies = (signedCopies.get(document.id) ?? []).sort(
      (left, right) => left.version - right.version,
    )
    rows.push({
      kind: 'document',
      document,
      isSignedCopy: false,
      isRelatedUpload: false,
      contextOnly: kind === 'uploaded_file',
      finalizedBySignedCopy: copies.length > 0,
      parentName: null,
    })
    if (kind !== 'uploaded_file') {
      rows.push(
        ...copies.map((signedCopy) => ({
          kind: 'document' as const,
          document: signedCopy,
          isSignedCopy: true,
          isRelatedUpload: false,
          contextOnly: false,
          finalizedBySignedCopy: false,
          parentName: document.name,
        })),
      )
    }
    rows.push(
      ...relatedUploads.map((file) => ({
        kind: 'document' as const,
        document: file,
        isSignedCopy: false,
        isRelatedUpload: true,
        contextOnly: false,
        finalizedBySignedCopy: false,
        parentName: document.name,
      })),
    )
  }

  for (const [id, group] of unattachedFiles) {
    const files =
      kind === 'all' || kind === 'uploaded_file' || kind === group.parentType ? group.files : []
    if (!files.length) continue
    rows.push({ kind: 'group', id, label: group.label, parentType: group.parentType })
    rows.push(
      ...files.map((file) => ({
        kind: 'document' as const,
        document: file,
        isSignedCopy: false,
        isRelatedUpload: true,
        contextOnly: false,
        finalizedBySignedCopy: false,
        parentName: group.label,
      })),
    )
  }
  return rows
}

export function DocumentsPage() {
  const queryClient = useQueryClient()
  const documents = useQuery({ queryKey: ['documents'], queryFn: api.documents })
  const [previewId, setPreviewId] = useState<number | null>(null)
  const [kind, setKind] = useState('all')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadDocument = useMutation({
    mutationFn: api.uploadDocument,
    onSuccess: async () => {
      setSelectedFile(null)
      if (fileInput.current) fileInput.current.value = ''
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['documents'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
    },
  })
  const removeDocument = useMutation({
    mutationFn: api.deleteDocument,
    onSuccess: async (_, deletedId) => {
      if (previewId === deletedId) setPreviewId(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['documents'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
    },
  })
  const libraryRows = documentLibraryRows(documents.data ?? [], kind)
  return (
    <>
      <PageHeader
        eyebrow="Library / Local documents"
        title="Documents"
        description="Generated business PDFs and uploaded reference files, stored on this device and linked to their records."
      />
      <Panel shadow>
        <div className="section-heading">
          <h2>Upload a reference file</h2>
        </div>
        <ErrorMessage error={uploadDocument.error} />
        <form
          className="document-upload-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (selectedFile) uploadDocument.mutate(selectedFile)
          }}
        >
          <div className="field">
            <label htmlFor="reference-file">Choose a file</label>
            <input
              ref={fileInput}
              id="reference-file"
              name="reference-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={(event) => setSelectedFile(event.currentTarget.files?.[0] ?? null)}
              aria-describedby="reference-file-hint"
            />
          </div>
          <button
            className="button button--primary"
            type="submit"
            disabled={!selectedFile || uploadDocument.isPending}
          >
            {uploadDocument.isPending ? 'Saving file…' : 'Add to document library'}
          </button>
        </form>
        <p id="reference-file-hint" className="field-hint document-upload-hint">
          PDF, JPG, or PNG up to 25 MB. These reference uploads stay in the local library without a
          client, booking, or invoice association.
          {selectedFile && <strong> Selected: {selectedFile.name}</strong>}
        </p>
      </Panel>
      <Panel>
        <ErrorMessage error={documents.error || removeDocument.error} />
        <p className="muted">
          Draft PDFs are working copies. Agreement PDFs awaiting signatures show as pending. Final
          PDFs are accepted or issued versions. Uploaded files linked to a record nest beneath its
          PDF with an elbow arrow; standalone files appear under Reference uploads. Deleting a file
          here does not change its source record.
        </p>
        <div className="filter-row filter-row--single">
          <div className="field">
            <label htmlFor="document-type">Document type</label>
            <select
              id="document-type"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="all">All documents</option>
              <option value="agreement">Master agreements</option>
              <option value="booking_confirmation">Booking confirmations</option>
              <option value="invoice">Invoices</option>
              <option value="uploaded_file">Uploaded files</option>
            </select>
          </div>
        </div>
        {documents.isLoading ? (
          <Loading />
        ) : libraryRows.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Client</th>
                  <th>Related reference</th>
                  <th>Version</th>
                  <th>Added</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {libraryRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <tr key={row.id} className="document-group-row">
                        <th colSpan={7}>{row.label}</th>
                      </tr>
                    )
                  }
                  const { document } = row
                  const relatedPath = relatedDocumentPath(document)
                  return (
                    <tr
                      key={document.id}
                      className={
                        row.isSignedCopy || row.isRelatedUpload
                          ? 'document-row--signed-copy'
                          : row.contextOnly
                            ? 'document-row--context'
                            : undefined
                      }
                    >
                      <td>
                        <div className="document-name-cell">
                          {(row.isSignedCopy || row.isRelatedUpload) && (
                            <span className="document-child-arrow" aria-hidden="true">
                              ↳
                            </span>
                          )}
                          <div>
                            <strong>{document.name}</strong>
                            <small className="table-subline">
                              {row.isSignedCopy
                                ? `Signed copy of ${row.parentName}`
                                : row.isRelatedUpload
                                  ? `Related file · ${row.parentName}`
                                  : document.document_type.replaceAll('_', ' ')}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        {document.client_id && document.client_name ? (
                          <Link to={`/clients/${document.client_id}`}>{document.client_name}</Link>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {document.document_type === 'uploaded_file' ? (
                          document.related_reference ? (
                            relatedPath ? (
                              <Link to={relatedPath}>{document.related_reference}</Link>
                            ) : (
                              document.related_reference
                            )
                          ) : (
                            '—'
                          )
                        ) : (
                          document.invoice_reference ||
                          document.booking_reference ||
                          document.reference
                        )}
                      </td>
                      <td>
                        {document.document_type === 'uploaded_file'
                          ? document.related_reference
                            ? 'Attachment'
                            : '—'
                          : `v${document.version}`}
                      </td>
                      <td>{dateLabel(document.created_at)}</td>
                      <td>
                        <Status
                          value={
                            row.finalizedBySignedCopy
                              ? 'Finalized'
                              : row.isSignedCopy
                                ? 'Signed copy'
                                : document.document_type === 'uploaded_file'
                                  ? 'Stored locally'
                                  : document.status === 'pending'
                                    ? 'Pending signature'
                                    : document.status === 'final'
                                      ? 'Final PDF'
                                      : 'Draft PDF'
                          }
                        />
                      </td>
                      <td className="action-cell">
                        <button
                          className="text-button"
                          onClick={() =>
                            setPreviewId(previewId === document.id ? null : document.id)
                          }
                        >
                          {previewId === document.id ? 'Close preview' : 'Preview'}
                        </button>
                        <a className="text-button" href={api.downloadUrl(document.id)}>
                          Download
                        </a>
                        <button
                          className="text-button text-button--danger"
                          type="button"
                          disabled={removeDocument.isPending}
                          aria-label={`Delete ${document.name}`}
                          onClick={() => {
                            const confirmed = window.confirm(
                              document.document_type === 'uploaded_file'
                                ? `Permanently delete ${document.name} from the local document library?`
                                : `Permanently delete ${document.name} and remove it from the document library? The related ${document.document_type.replaceAll('_', ' ')} record will remain.`,
                            )
                            if (confirmed) removeDocument.mutate(document.id)
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No documents"
            detail="Save a PDF from an agreement, booking, or invoice, or upload a local reference file."
          />
        )}
      </Panel>
      {previewId && (
        <Panel shadow>
          <div className="section-heading">
            <h2>Saved document preview</h2>
            <button
              className="button button--quiet"
              type="button"
              onClick={() => setPreviewId(null)}
            >
              Close
            </button>
          </div>
          <iframe
            className="pdf-preview"
            title="Saved document PDF preview"
            src={api.documentPreviewUrl(previewId)}
          />
          <p className="muted">
            This is the stored file. Generated PDFs remain unchanged when current client or booking
            data changes.
          </p>
        </Panel>
      )}
    </>
  )
}
