// 쿠폰 개인 구매 API(RTK Query). 생성물에 tags 만 덧붙인다. 사면 쿠폰 잔량(Coupon)과 구매 내역이 바뀐다.
import { generatedApi } from '../../platform/api/generated';

export const billingApi = generatedApi.enhanceEndpoints({
  addTagTypes: ['Coupon', 'CouponOrder'],
  endpoints: {
    getCouponBundles: {},
    getCouponOrders: { providesTags: ['CouponOrder'], keepUnusedDataFor: 0 },
    purchaseCoupons: { invalidatesTags: ['Coupon', 'CouponOrder'] },
  },
});

export const { useGetCouponBundlesQuery, useGetCouponOrdersQuery, usePurchaseCouponsMutation } = billingApi;
