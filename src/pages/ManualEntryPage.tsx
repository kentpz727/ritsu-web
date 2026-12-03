import { Link } from 'react-router-dom';
import { ManualEntryForm } from '../components/ManualEntry.tsx';

export default function ManualEntryPage() {
  return (
    <div style={{ maxWidth: 720 }}>
      <h1 className="page-title">Add score</h1>
      <p>
        <Link to="/">Back to scores</Link>
      </p>
      <ManualEntryForm />
    </div>
  );
}
