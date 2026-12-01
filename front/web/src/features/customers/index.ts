// customers feature의 유일한 공개 면(A1). 다른 feature·page는 이 파일로만 import한다.
export { CustomerList } from './components/CustomerList';
export { CustomerForm } from './components/CustomerForm';
export { CustomerDetail } from './components/CustomerDetail';
export type { CustomerDetail as CustomerDetailData, CustomerFields } from './model/types';
export { useListCustomersQuery } from './api';
