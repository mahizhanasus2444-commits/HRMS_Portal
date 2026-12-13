import { Link } from 'react-router'
import { FolderLock, Info, LayoutGrid, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { Button, Card, PageHeader } from '../../components/ui'
import { DocumentChecklistPanel } from './components'

/** /documents — every employee's personal document checklist with drag & drop upload, preview and status. */
export default function MyDocuments() {
  const { isHr } = useAuth()
  return (
    <div className="space-y-6">
      <PageHeader icon={<FolderLock />} title="My documents" subtitle="Upload your joining documents and track their verification."
        actions={isHr && <Link to="/documents/hr"><Button variant="secondary" icon={<LayoutGrid className="size-4" />}>HR document tracker</Button></Link>} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="p-4 sm:p-5">
          <DocumentChecklistPanel />
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="size-4 text-emerald-500" />Private & secure</div>
            <p className="mt-2 text-sm text-muted">Only you, your reporting managers and HR can open your documents. Files are stored privately on the company server.</p>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-bold"><Info className="size-4 text-brand-500" />Tips</div>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-muted">
              <li>Scan both sides of ID cards into one PDF.</li>
              <li>Accepted: PDF, JPG, PNG, WEBP, DOC, DOCX — up to 10 MB each.</li>
              <li>You can delete a file while it's pending review. After review, ask HR.</li>
              <li>Rejected documents show HR's note — upload a corrected copy.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
