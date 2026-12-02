import { useParams } from 'react-router';
import { CustomerForm } from './components/CustomerForm';

/** 고객 등록(/customers/new)·수정(/customers/:id/edit) */
export function CustomerFormPage() {
  const { id } = useParams();
  return <CustomerForm id={id} />;
}
