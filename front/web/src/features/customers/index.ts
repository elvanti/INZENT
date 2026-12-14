// customers feature의 유일한 공개 면(A1). 다른 feature·app은 이 파일로만 import한다.
export { CustomersPage } from './CustomersPage';
export { CustomerDetailPage, TO_TABS, type CustomerActionsRender, type CustomerTabsRender } from './CustomerDetailPage';
export { CustomerFormPage } from './CustomerFormPage';
export { CustomerImportPage } from './CustomerImportPage';
export type { CustomerDetail as CustomerDetailData, CustomerFields } from './model/types';
export { useGetCustomerQuery, useListCustomersQuery } from './api';
export { useListPoliciesQuery } from './api';
