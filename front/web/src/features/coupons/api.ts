// 고객 인증 링크 쿠폰 API(RTK Query). 생성물에 tags 만 덧붙인다. 링크 발급·회수·고객 제출·구매로 몫이 바뀌므로 오래 두지 않는다.
import { generatedApi } from '../../platform/api/generated';

export const couponApi = generatedApi.enhanceEndpoints({
  addTagTypes: ['Coupon', 'CouponOrder'],
  endpoints: {
    getCoupons: { providesTags: ['Coupon'], keepUnusedDataFor: 0 },
    distributeCoupons: { invalidatesTags: ['Coupon'] },
    testChargeCoupons: { invalidatesTags: ['Coupon'] },
    getCouponBundles: {},
    getCouponOrders: { providesTags: ['CouponOrder'], keepUnusedDataFor: 0 },
    purchaseCoupons: { invalidatesTags: ['Coupon', 'CouponOrder'] },
    getCouponDevTargets: { keepUnusedDataFor: 0 },
    sendCouponsAsDeveloper: { invalidatesTags: ['Coupon'] },
  },
});

export const {
  useGetCouponsQuery,
  useDistributeCouponsMutation,
  useTestChargeCouponsMutation,
  useGetCouponBundlesQuery,
  useGetCouponOrdersQuery,
  usePurchaseCouponsMutation,
  useLazyGetCouponDevTargetsQuery,
  useSendCouponsAsDeveloperMutation,
} = couponApi;
