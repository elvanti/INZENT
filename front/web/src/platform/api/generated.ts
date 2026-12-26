import { baseApi as api } from './baseApi';
const injectedRtkApi = api.injectEndpoints({
  endpoints: (build) => ({
    getHealth: build.query<GetHealthApiResponse, GetHealthApiArg>({
      query: () => ({ url: `/v1/health` }),
    }),
    signup: build.mutation<SignupApiResponse, SignupApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/signup`, method: 'POST', body: queryArg.body }),
    }),
    signupOrg: build.mutation<SignupOrgApiResponse, SignupOrgApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/signup/org`, method: 'POST', body: queryArg.body }),
    }),
    signupJoin: build.mutation<SignupJoinApiResponse, SignupJoinApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/signup/join`, method: 'POST', body: queryArg.body }),
    }),
    login: build.mutation<LoginApiResponse, LoginApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/login`, method: 'POST', body: queryArg.body }),
    }),
    loginMfa: build.mutation<LoginMfaApiResponse, LoginMfaApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/login/mfa`, method: 'POST', body: queryArg.body }),
    }),
    logout: build.mutation<LogoutApiResponse, LogoutApiArg>({
      query: () => ({ url: `/v1/auth/logout`, method: 'POST' }),
    }),
    passwordResetRequest: build.mutation<PasswordResetRequestApiResponse, PasswordResetRequestApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/password-reset/request`, method: 'POST', body: queryArg.body }),
    }),
    passwordResetConfirm: build.mutation<PasswordResetConfirmApiResponse, PasswordResetConfirmApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/password-reset/confirm`, method: 'POST', body: queryArg.body }),
    }),
    totpSetup: build.mutation<TotpSetupApiResponse, TotpSetupApiArg>({
      query: () => ({ url: `/v1/auth/totp/setup`, method: 'POST' }),
    }),
    totpConfirm: build.mutation<TotpConfirmApiResponse, TotpConfirmApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/totp/confirm`, method: 'POST', body: queryArg.body }),
    }),
    totpStepUp: build.mutation<TotpStepUpApiResponse, TotpStepUpApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/totp/verify`, method: 'POST', body: queryArg.body }),
    }),
    acceptInvitation: build.mutation<AcceptInvitationApiResponse, AcceptInvitationApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/invitations/accept`, method: 'POST', body: queryArg.body }),
    }),
    oauthProviders: build.query<OauthProvidersApiResponse, OauthProvidersApiArg>({
      query: () => ({ url: `/v1/auth/oauth/providers` }),
    }),
    oauthStart: build.mutation<OauthStartApiResponse, OauthStartApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/oauth/${queryArg.provider}/start`, method: 'POST' }),
    }),
    oauthLinkStart: build.mutation<OauthLinkStartApiResponse, OauthLinkStartApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/oauth/${queryArg.provider}/link/start`, method: 'POST' }),
    }),
    oauthLogin: build.mutation<OauthLoginApiResponse, OauthLoginApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/oauth/${queryArg.provider}/login`, method: 'POST', body: queryArg.body }),
    }),
    oauthLink: build.mutation<OauthLinkApiResponse, OauthLinkApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/oauth/${queryArg.provider}/link`, method: 'POST', body: queryArg.body }),
    }),
    oauthIdentities: build.query<OauthIdentitiesApiResponse, OauthIdentitiesApiArg>({
      query: () => ({ url: `/v1/auth/oauth/identities` }),
    }),
    oauthUnlink: build.mutation<OauthUnlinkApiResponse, OauthUnlinkApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/oauth/identities/${queryArg.provider}`, method: 'DELETE' }),
    }),
    getMe: build.query<GetMeApiResponse, GetMeApiArg>({
      query: () => ({ url: `/v1/me` }),
    }),
    updateMyProfile: build.mutation<UpdateMyProfileApiResponse, UpdateMyProfileApiArg>({
      query: (queryArg) => ({ url: `/v1/me/profile`, method: 'PATCH', body: queryArg.body }),
    }),
    switchTenant: build.mutation<SwitchTenantApiResponse, SwitchTenantApiArg>({
      query: (queryArg) => ({ url: `/v1/me/active-tenant`, method: 'POST', body: queryArg.body }),
    }),
    getFeatures: build.query<GetFeaturesApiResponse, GetFeaturesApiArg>({
      query: () => ({ url: `/v1/me/features` }),
    }),
    listMembers: build.query<ListMembersApiResponse, ListMembersApiArg>({
      query: () => ({ url: `/v1/tenant/members` }),
    }),
    changeMemberRole: build.mutation<ChangeMemberRoleApiResponse, ChangeMemberRoleApiArg>({
      query: (queryArg) => ({ url: `/v1/tenant/members/${queryArg.userId}`, method: 'PATCH', body: queryArg.body }),
    }),
    createInvitation: build.mutation<CreateInvitationApiResponse, CreateInvitationApiArg>({
      query: (queryArg) => ({ url: `/v1/tenant/invitations`, method: 'POST', body: queryArg.body }),
    }),
    listAudit: build.query<ListAuditApiResponse, ListAuditApiArg>({
      query: (queryArg) => ({
        url: `/v1/audit`,
        params: {
          before: queryArg.before,
          limit: queryArg.limit,
        },
      }),
    }),
    listCustomers: build.query<ListCustomersApiResponse, ListCustomersApiArg>({
      query: (queryArg) => ({
        url: `/v1/customers`,
        params: {
          q: queryArg.q,
          ownerUserId: queryArg.ownerUserId,
          sort: queryArg.sort,
          limit: queryArg.limit,
          offset: queryArg.offset,
        },
      }),
    }),
    createCustomer: build.mutation<CreateCustomerApiResponse, CreateCustomerApiArg>({
      query: (queryArg) => ({ url: `/v1/customers`, method: 'POST', body: queryArg.body }),
    }),
    listCustomerOverview: build.query<ListCustomerOverviewApiResponse, ListCustomerOverviewApiArg>({
      query: (queryArg) => ({
        url: `/v1/customers/overview`,
        params: {
          q: queryArg.q,
          lookup: queryArg.lookup,
          next: queryArg.next,
          sort: queryArg.sort,
          limit: queryArg.limit,
          offset: queryArg.offset,
        },
      }),
    }),
    getCustomer: build.query<GetCustomerApiResponse, GetCustomerApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}` }),
    }),
    updateCustomer: build.mutation<UpdateCustomerApiResponse, UpdateCustomerApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}`, method: 'PATCH', body: queryArg.body }),
    }),
    deleteCustomer: build.mutation<DeleteCustomerApiResponse, DeleteCustomerApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}`, method: 'DELETE' }),
    }),
    putCustomerMedicalNote: build.mutation<PutCustomerMedicalNoteApiResponse, PutCustomerMedicalNoteApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/medical-note`, method: 'PUT', body: queryArg.body }),
    }),
    listClaimTemplates: build.query<ListClaimTemplatesApiResponse, ListClaimTemplatesApiArg>({
      query: () => ({ url: `/v1/claim-templates` }),
    }),
    listClaims: build.query<ListClaimsApiResponse, ListClaimsApiArg>({
      query: (queryArg) => ({
        url: `/v1/claims`,
        params: {
          tab: queryArg.tab,
          customerId: queryArg.customerId,
          q: queryArg.q,
          line: queryArg.line,
          insurerId: queryArg.insurerId,
          days: queryArg.days,
          sort: queryArg.sort,
          dir: queryArg.dir,
          limit: queryArg.limit,
          offset: queryArg.offset,
        },
      }),
    }),
    createClaim: build.mutation<CreateClaimApiResponse, CreateClaimApiArg>({
      query: (queryArg) => ({ url: `/v1/claims`, method: 'POST', body: queryArg.body }),
    }),
    listUrgentClaims: build.query<ListUrgentClaimsApiResponse, ListUrgentClaimsApiArg>({
      query: () => ({ url: `/v1/claims/urgent` }),
    }),
    exportClaims: build.query<ExportClaimsApiResponse, ExportClaimsApiArg>({
      query: (queryArg) => ({
        url: `/v1/claims/export`,
        params: {
          tab: queryArg.tab,
        },
      }),
    }),
    checkClaimsBulkSend: build.mutation<CheckClaimsBulkSendApiResponse, CheckClaimsBulkSendApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/bulk-check`, method: 'POST', body: queryArg.body }),
    }),
    getClaim: build.query<GetClaimApiResponse, GetClaimApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}` }),
    }),
    updateClaim: build.mutation<UpdateClaimApiResponse, UpdateClaimApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}`, method: 'PATCH', body: queryArg.body }),
    }),
    deleteClaim: build.mutation<DeleteClaimApiResponse, DeleteClaimApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}`, method: 'DELETE' }),
    }),
    setClaimNotes: build.mutation<SetClaimNotesApiResponse, SetClaimNotesApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/notes`, method: 'PUT', body: queryArg.body }),
    }),
    setClaimTargets: build.mutation<SetClaimTargetsApiResponse, SetClaimTargetsApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/targets`, method: 'PUT', body: queryArg.body }),
    }),
    transitionClaim: build.mutation<TransitionClaimApiResponse, TransitionClaimApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/status`, method: 'POST', body: queryArg.body }),
    }),
    reclaimClaim: build.mutation<ReclaimClaimApiResponse, ReclaimClaimApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/reclaim`, method: 'POST' }),
    }),
    sendClaimFax: build.mutation<SendClaimFaxApiResponse, SendClaimFaxApiArg>({
      query: (queryArg) => ({
        url: `/v1/claim-targets/${queryArg.targetId}/fax`,
        method: 'POST',
        params: {
          requestNo: queryArg.requestNo,
        },
      }),
    }),
    recordDeliveryOutcome: build.mutation<RecordDeliveryOutcomeApiResponse, RecordDeliveryOutcomeApiArg>({
      query: (queryArg) => ({
        url: `/v1/claim-targets/${queryArg.targetId}/transmissions`,
        method: 'POST',
        body: queryArg.body,
      }),
    }),
    getClaimDelivery: build.query<GetClaimDeliveryApiResponse, GetClaimDeliveryApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.claimId}/delivery` }),
    }),
    getFaxSetting: build.query<GetFaxSettingApiResponse, GetFaxSettingApiArg>({
      query: () => ({ url: `/v1/tenant/fax-setting` }),
    }),
    saveFaxSetting: build.mutation<SaveFaxSettingApiResponse, SaveFaxSettingApiArg>({
      query: (queryArg) => ({ url: `/v1/tenant/fax-setting`, method: 'PUT', body: queryArg.body }),
    }),
    deleteFaxSetting: build.mutation<DeleteFaxSettingApiResponse, DeleteFaxSettingApiArg>({
      query: () => ({ url: `/v1/tenant/fax-setting`, method: 'DELETE' }),
    }),
    listRelations: build.query<ListRelationsApiResponse, ListRelationsApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/relations` }),
    }),
    addRelation: build.mutation<AddRelationApiResponse, AddRelationApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/relations`, method: 'POST', body: queryArg.body }),
    }),
    removeRelation: build.mutation<RemoveRelationApiResponse, RemoveRelationApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/relations/${queryArg.relatedId}`, method: 'DELETE' }),
    }),
    listPolicies: build.query<ListPoliciesApiResponse, ListPoliciesApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/policies` }),
    }),
    createPolicy: build.mutation<CreatePolicyApiResponse, CreatePolicyApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/policies`, method: 'POST', body: queryArg.body }),
    }),
    updatePolicy: build.mutation<UpdatePolicyApiResponse, UpdatePolicyApiArg>({
      query: (queryArg) => ({ url: `/v1/policies/${queryArg.id}`, method: 'PATCH', body: queryArg.body }),
    }),
    deletePolicy: build.mutation<DeletePolicyApiResponse, DeletePolicyApiArg>({
      query: (queryArg) => ({ url: `/v1/policies/${queryArg.id}`, method: 'DELETE' }),
    }),
    setPolicyCertificate: build.mutation<SetPolicyCertificateApiResponse, SetPolicyCertificateApiArg>({
      query: (queryArg) => ({ url: `/v1/policies/${queryArg.id}/certificate`, method: 'PUT', body: queryArg.body }),
    }),
    listConsultations: build.query<ListConsultationsApiResponse, ListConsultationsApiArg>({
      query: (queryArg) => ({
        url: `/v1/consultations`,
        params: {
          from: queryArg['from'],
          to: queryArg.to,
          customerId: queryArg.customerId,
        },
      }),
    }),
    createConsultation: build.mutation<CreateConsultationApiResponse, CreateConsultationApiArg>({
      query: (queryArg) => ({ url: `/v1/consultations`, method: 'POST', body: queryArg.body }),
    }),
    updateConsultation: build.mutation<UpdateConsultationApiResponse, UpdateConsultationApiArg>({
      query: (queryArg) => ({ url: `/v1/consultations/${queryArg.id}`, method: 'PATCH', body: queryArg.body }),
    }),
    deleteConsultation: build.mutation<DeleteConsultationApiResponse, DeleteConsultationApiArg>({
      query: (queryArg) => ({ url: `/v1/consultations/${queryArg.id}`, method: 'DELETE' }),
    }),
    setConsultationStatus: build.mutation<SetConsultationStatusApiResponse, SetConsultationStatusApiArg>({
      query: (queryArg) => ({ url: `/v1/consultations/${queryArg.id}/status`, method: 'PUT', body: queryArg.body }),
    }),
    getScheduleSources: build.query<GetScheduleSourcesApiResponse, GetScheduleSourcesApiArg>({
      query: (queryArg) => ({
        url: `/v1/schedule/sources`,
        params: {
          from: queryArg['from'],
          to: queryArg.to,
        },
      }),
    }),
    getPerformanceSources: build.query<GetPerformanceSourcesApiResponse, GetPerformanceSourcesApiArg>({
      query: (queryArg) => ({
        url: `/v1/performance`,
        params: {
          month: queryArg.month,
        },
      }),
    }),
    setPerformanceTarget: build.mutation<SetPerformanceTargetApiResponse, SetPerformanceTargetApiArg>({
      query: (queryArg) => ({ url: `/v1/performance/targets/${queryArg.month}`, method: 'PUT', body: queryArg.body }),
    }),
    getPlannerProfile: build.query<GetPlannerProfileApiResponse, GetPlannerProfileApiArg>({
      query: () => ({ url: `/v1/me/planner-profile` }),
    }),
    updatePlannerProfile: build.mutation<UpdatePlannerProfileApiResponse, UpdatePlannerProfileApiArg>({
      query: (queryArg) => ({ url: `/v1/me/planner-profile`, method: 'PUT', body: queryArg.body }),
    }),
    putPlannerPhoto: build.mutation<PutPlannerPhotoApiResponse, PutPlannerPhotoApiArg>({
      query: (queryArg) => ({ url: `/v1/me/planner-profile/photo`, method: 'PUT', body: queryArg.body }),
    }),
    deletePlannerPhoto: build.mutation<DeletePlannerPhotoApiResponse, DeletePlannerPhotoApiArg>({
      query: () => ({ url: `/v1/me/planner-profile/photo`, method: 'DELETE' }),
    }),
    setPlannerCard: build.mutation<SetPlannerCardApiResponse, SetPlannerCardApiArg>({
      query: (queryArg) => ({ url: `/v1/me/planner-profile/card`, method: 'POST', body: queryArg.body }),
    }),
    putPlannerInsurerCode: build.mutation<PutPlannerInsurerCodeApiResponse, PutPlannerInsurerCodeApiArg>({
      query: (queryArg) => ({ url: `/v1/me/insurer-codes/${queryArg.insurerId}`, method: 'PUT', body: queryArg.body }),
    }),
    deletePlannerInsurerCode: build.mutation<DeletePlannerInsurerCodeApiResponse, DeletePlannerInsurerCodeApiArg>({
      query: (queryArg) => ({ url: `/v1/me/insurer-codes/${queryArg.insurerId}`, method: 'DELETE' }),
    }),
    getPushConfig: build.query<GetPushConfigApiResponse, GetPushConfigApiArg>({
      query: () => ({ url: `/v1/me/push` }),
    }),
    checkPushSubscription: build.mutation<CheckPushSubscriptionApiResponse, CheckPushSubscriptionApiArg>({
      query: (queryArg) => ({ url: `/v1/me/push/subscriptions/check`, method: 'POST', body: queryArg.body }),
    }),
    putPushSubscription: build.mutation<PutPushSubscriptionApiResponse, PutPushSubscriptionApiArg>({
      query: (queryArg) => ({ url: `/v1/me/push/subscriptions`, method: 'PUT', body: queryArg.body }),
    }),
    deletePushSubscription: build.mutation<DeletePushSubscriptionApiResponse, DeletePushSubscriptionApiArg>({
      query: (queryArg) => ({ url: `/v1/me/push/subscriptions`, method: 'DELETE', body: queryArg.body }),
    }),
    sendPushTest: build.mutation<SendPushTestApiResponse, SendPushTestApiArg>({
      query: (queryArg) => ({ url: `/v1/me/push/test`, method: 'POST', body: queryArg.body }),
    }),
    registerFirstDevice: build.mutation<RegisterFirstDeviceApiResponse, RegisterFirstDeviceApiArg>({
      query: (queryArg) => ({ url: `/v1/devices/first`, method: 'POST', body: queryArg.body }),
    }),
    useDevice: build.mutation<UseDeviceApiResponse, UseDeviceApiArg>({
      query: (queryArg) => ({ url: `/v1/devices/${queryArg.id}/use`, method: 'POST' }),
    }),
    listDevices: build.query<ListDevicesApiResponse, ListDevicesApiArg>({
      query: () => ({ url: `/v1/devices` }),
    }),
    ackKeySetup: build.mutation<AckKeySetupApiResponse, AckKeySetupApiArg>({
      query: () => ({ url: `/v1/me/key-setup-ack`, method: 'POST' }),
    }),
    recipientKeys: build.query<RecipientKeysApiResponse, RecipientKeysApiArg>({
      query: (queryArg) => ({
        url: `/v1/recipient-keys`,
        params: {
          ownerUserId: queryArg.ownerUserId,
        },
      }),
    }),
    requestDeviceEnrollment: build.mutation<RequestDeviceEnrollmentApiResponse, RequestDeviceEnrollmentApiArg>({
      query: (queryArg) => ({ url: `/v1/devices/enrollments`, method: 'POST', body: queryArg.body }),
    }),
    getDeviceEnrollment: build.query<GetDeviceEnrollmentApiResponse, GetDeviceEnrollmentApiArg>({
      query: (queryArg) => ({ url: `/v1/devices/enrollments/${queryArg.id}` }),
    }),
    verifyDeviceEnrollmentCode: build.mutation<VerifyDeviceEnrollmentCodeApiResponse, VerifyDeviceEnrollmentCodeApiArg>(
      {
        query: (queryArg) => ({ url: `/v1/devices/enrollments/verify`, method: 'POST', body: queryArg.body }),
      },
    ),
    confirmDeviceEnrollment: build.mutation<ConfirmDeviceEnrollmentApiResponse, ConfirmDeviceEnrollmentApiArg>({
      query: (queryArg) => ({
        url: `/v1/devices/enrollments/${queryArg.id}/confirm`,
        method: 'POST',
        body: queryArg.body,
      }),
    }),
    getEnrollmentChallenge: build.query<GetEnrollmentChallengeApiResponse, GetEnrollmentChallengeApiArg>({
      query: (queryArg) => ({ url: `/v1/devices/enrollments/${queryArg.id}/challenge` }),
    }),
    listEnrollmentRewrap: build.query<ListEnrollmentRewrapApiResponse, ListEnrollmentRewrapApiArg>({
      query: (queryArg) => ({
        url: `/v1/devices/enrollments/${queryArg.id}/rewrap`,
        headers: {
          'x-approver-proof': queryArg['x-approver-proof'],
        },
        params: {
          after: queryArg.after,
          limit: queryArg.limit,
        },
      }),
    }),
    submitEnrollmentRewrap: build.mutation<SubmitEnrollmentRewrapApiResponse, SubmitEnrollmentRewrapApiArg>({
      query: (queryArg) => ({
        url: `/v1/devices/enrollments/${queryArg.id}/rewrap`,
        method: 'POST',
        body: queryArg.body,
        headers: {
          'x-approver-proof': queryArg['x-approver-proof'],
        },
      }),
    }),
    activateDeviceEnrollment: build.mutation<ActivateDeviceEnrollmentApiResponse, ActivateDeviceEnrollmentApiArg>({
      query: (queryArg) => ({
        url: `/v1/devices/enrollments/${queryArg.id}/activate`,
        method: 'POST',
        headers: {
          'x-approver-proof': queryArg['x-approver-proof'],
        },
      }),
    }),
    getRevokeChallenge: build.mutation<GetRevokeChallengeApiResponse, GetRevokeChallengeApiArg>({
      query: (queryArg) => ({ url: `/v1/devices/${queryArg.id}/revoke/challenge`, method: 'POST' }),
    }),
    revokeDevice: build.mutation<RevokeDeviceApiResponse, RevokeDeviceApiArg>({
      query: (queryArg) => ({ url: `/v1/devices/${queryArg.id}/revoke`, method: 'POST', body: queryArg.body }),
    }),
    getKeyLossStatus: build.query<GetKeyLossStatusApiResponse, GetKeyLossStatusApiArg>({
      query: () => ({ url: `/v1/devices/loss` }),
    }),
    requestKeyLoss: build.mutation<RequestKeyLossApiResponse, RequestKeyLossApiArg>({
      query: () => ({ url: `/v1/devices/loss/request`, method: 'POST' }),
    }),
    cancelKeyLoss: build.mutation<CancelKeyLossApiResponse, CancelKeyLossApiArg>({
      query: () => ({ url: `/v1/devices/loss/cancel`, method: 'POST' }),
    }),
    declareKeyLoss: build.mutation<DeclareKeyLossApiResponse, DeclareKeyLossApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/key-loss/declare`, method: 'POST', body: queryArg.body }),
    }),
    cancelKeyLossByLink: build.mutation<CancelKeyLossByLinkApiResponse, CancelKeyLossByLinkApiArg>({
      query: (queryArg) => ({ url: `/v1/auth/key-loss/cancel`, method: 'POST', body: queryArg.body }),
    }),
    putCustomerSensitive: build.mutation<PutCustomerSensitiveApiResponse, PutCustomerSensitiveApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/sensitive`, method: 'PUT', body: queryArg.body }),
    }),
    getCustomerSensitive: build.query<GetCustomerSensitiveApiResponse, GetCustomerSensitiveApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/sensitive` }),
    }),
    listCustomerAccounts: build.query<ListCustomerAccountsApiResponse, ListCustomerAccountsApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/accounts` }),
    }),
    addCustomerAccount: build.mutation<AddCustomerAccountApiResponse, AddCustomerAccountApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/accounts`, method: 'POST', body: queryArg.body }),
    }),
    updateCustomerAccount: build.mutation<UpdateCustomerAccountApiResponse, UpdateCustomerAccountApiArg>({
      query: (queryArg) => ({
        url: `/v1/customers/${queryArg.id}/accounts/${queryArg.accountId}`,
        method: 'PUT',
        body: queryArg.body,
      }),
    }),
    deleteCustomerAccount: build.mutation<DeleteCustomerAccountApiResponse, DeleteCustomerAccountApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/accounts/${queryArg.accountId}`, method: 'DELETE' }),
    }),
    getCustomerAccountSensitive: build.query<GetCustomerAccountSensitiveApiResponse, GetCustomerAccountSensitiveApiArg>(
      {
        query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/accounts/${queryArg.accountId}/sensitive` }),
      },
    ),
    getCustomerSensitiveView: build.query<GetCustomerSensitiveViewApiResponse, GetCustomerSensitiveViewApiArg>({
      query: (queryArg) => ({
        url: `/v1/customers/${queryArg.id}/sensitive-view`,
        params: {
          view: queryArg.view,
        },
      }),
    }),
    getClaimSensitiveView: build.query<GetClaimSensitiveViewApiResponse, GetClaimSensitiveViewApiArg>({
      query: (queryArg) => ({
        url: `/v1/claims/${queryArg.id}/sensitive-view`,
        params: {
          view: queryArg.view,
        },
      }),
    }),
    getClaimSensitiveValues: build.query<GetClaimSensitiveValuesApiResponse, GetClaimSensitiveValuesApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/sensitive-values` }),
    }),
    getFileKey: build.query<GetFileKeyApiResponse, GetFileKeyApiArg>({
      query: (queryArg) => ({ url: `/v1/files/${queryArg.id}/key` }),
    }),
    getSignatureStroke: build.query<GetSignatureStrokeApiResponse, GetSignatureStrokeApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/signatures/${queryArg.signatureId}/stroke` }),
    }),
    registerClaimDocuments: build.mutation<RegisterClaimDocumentsApiResponse, RegisterClaimDocumentsApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/documents`, method: 'POST', body: queryArg.body }),
    }),
    claimDocumentReady: build.mutation<ClaimDocumentReadyApiResponse, ClaimDocumentReadyApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/document-ready`, method: 'POST', body: queryArg.body }),
    }),
    registerFile: build.mutation<RegisterFileApiResponse, RegisterFileApiArg>({
      query: (queryArg) => ({ url: `/v1/files`, method: 'POST', body: queryArg.body }),
    }),
    uploadFileContent: build.mutation<UploadFileContentApiResponse, UploadFileContentApiArg>({
      query: (queryArg) => ({ url: `/v1/files/${queryArg.id}/content`, method: 'PUT' }),
    }),
    downloadFileContent: build.query<DownloadFileContentApiResponse, DownloadFileContentApiArg>({
      query: (queryArg) => ({ url: `/v1/files/${queryArg.id}/content` }),
    }),
    listAttachments: build.query<ListAttachmentsApiResponse, ListAttachmentsApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/attachments` }),
    }),
    addAttachment: build.mutation<AddAttachmentApiResponse, AddAttachmentApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/attachments`, method: 'POST', body: queryArg.body }),
    }),
    reorderAttachments: build.mutation<ReorderAttachmentsApiResponse, ReorderAttachmentsApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/attachments/order`, method: 'PUT', body: queryArg.body }),
    }),
    removeAttachment: build.mutation<RemoveAttachmentApiResponse, RemoveAttachmentApiArg>({
      query: (queryArg) => ({
        url: `/v1/claims/${queryArg.id}/attachments/${queryArg.attachmentId}`,
        method: 'DELETE',
      }),
    }),
    listSignatures: build.query<ListSignaturesApiResponse, ListSignaturesApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/signatures` }),
    }),
    addInPersonSignature: build.mutation<AddInPersonSignatureApiResponse, AddInPersonSignatureApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/signatures`, method: 'POST', body: queryArg.body }),
    }),
    listClaimParties: build.query<ListClaimPartiesApiResponse, ListClaimPartiesApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/parties` }),
    }),
    setClaimParties: build.mutation<SetClaimPartiesApiResponse, SetClaimPartiesApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/parties`, method: 'PUT', body: queryArg.body }),
    }),
    prefillClaimParties: build.query<PrefillClaimPartiesApiResponse, PrefillClaimPartiesApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/party-prefill` }),
    }),
    listConsentDocuments: build.query<ListConsentDocumentsApiResponse, ListConsentDocumentsApiArg>({
      query: () => ({ url: `/v1/consent-documents` }),
    }),
    customerConsents: build.query<CustomerConsentsApiResponse, CustomerConsentsApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/consents` }),
    }),
    recordConsent: build.mutation<RecordConsentApiResponse, RecordConsentApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/consents`, method: 'POST', body: queryArg.body }),
    }),
    revokeConsent: build.mutation<RevokeConsentApiResponse, RevokeConsentApiArg>({
      query: (queryArg) => ({ url: `/v1/consents/${queryArg.id}/revoke`, method: 'POST' }),
    }),
    issueSigningLink: build.mutation<IssueSigningLinkApiResponse, IssueSigningLinkApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/signing-links`, method: 'POST', body: queryArg.body }),
    }),
    listSigningLinks: build.query<ListSigningLinksApiResponse, ListSigningLinksApiArg>({
      query: (queryArg) => ({ url: `/v1/claims/${queryArg.id}/signing-links` }),
    }),
    revokeSigningLink: build.mutation<RevokeSigningLinkApiResponse, RevokeSigningLinkApiArg>({
      query: (queryArg) => ({ url: `/v1/signing-links/${queryArg.id}/revoke`, method: 'POST' }),
    }),
    issueUnclaimedLink: build.mutation<IssueUnclaimedLinkApiResponse, IssueUnclaimedLinkApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/unclaimed-links`, method: 'POST' }),
    }),
    listUnclaimedLinks: build.query<ListUnclaimedLinksApiResponse, ListUnclaimedLinksApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/unclaimed-links` }),
    }),
    revokeUnclaimedLink: build.mutation<RevokeUnclaimedLinkApiResponse, RevokeUnclaimedLinkApiArg>({
      query: (queryArg) => ({ url: `/v1/unclaimed-links/${queryArg.id}/revoke`, method: 'POST' }),
    }),
    getUnclaimedDecisions: build.query<GetUnclaimedDecisionsApiResponse, GetUnclaimedDecisionsApiArg>({
      query: (queryArg) => ({ url: `/v1/customers/${queryArg.id}/unclaimed-decisions` }),
    }),
    putUnclaimedDecisions: build.mutation<PutUnclaimedDecisionsApiResponse, PutUnclaimedDecisionsApiArg>({
      query: (queryArg) => ({
        url: `/v1/customers/${queryArg.id}/unclaimed-decisions`,
        method: 'PUT',
        body: queryArg.body,
      }),
    }),
    getCoupons: build.query<GetCouponsApiResponse, GetCouponsApiArg>({
      query: () => ({ url: `/v1/coupons` }),
    }),
    distributeCoupons: build.mutation<DistributeCouponsApiResponse, DistributeCouponsApiArg>({
      query: (queryArg) => ({ url: `/v1/coupons/distribute`, method: 'POST', body: queryArg.body }),
    }),
    testChargeCoupons: build.mutation<TestChargeCouponsApiResponse, TestChargeCouponsApiArg>({
      query: (queryArg) => ({ url: `/v1/coupons/test-charge`, method: 'POST', body: queryArg.body }),
    }),
    getCouponDevTargets: build.query<GetCouponDevTargetsApiResponse, GetCouponDevTargetsApiArg>({
      query: (queryArg) => ({
        url: `/v1/coupons/dev/targets`,
        params: {
          email: queryArg.email,
        },
      }),
    }),
    sendCouponsAsDeveloper: build.mutation<SendCouponsAsDeveloperApiResponse, SendCouponsAsDeveloperApiArg>({
      query: (queryArg) => ({ url: `/v1/coupons/dev/send`, method: 'POST', body: queryArg.body }),
    }),
    getCouponBundles: build.query<GetCouponBundlesApiResponse, GetCouponBundlesApiArg>({
      query: () => ({ url: `/v1/coupons/bundles` }),
    }),
    purchaseCoupons: build.mutation<PurchaseCouponsApiResponse, PurchaseCouponsApiArg>({
      query: (queryArg) => ({ url: `/v1/coupons/purchase`, method: 'POST', body: queryArg.body }),
    }),
    getCouponOrders: build.query<GetCouponOrdersApiResponse, GetCouponOrdersApiArg>({
      query: () => ({ url: `/v1/coupons/orders` }),
    }),
    listAssistantAssignments: build.query<ListAssistantAssignmentsApiResponse, ListAssistantAssignmentsApiArg>({
      query: () => ({ url: `/v1/tenant/assistant-assignments` }),
    }),
    assignAssistant: build.mutation<AssignAssistantApiResponse, AssignAssistantApiArg>({
      query: (queryArg) => ({ url: `/v1/tenant/assistant-assignments`, method: 'POST', body: queryArg.body }),
    }),
    revokeAssistantAssignment: build.mutation<RevokeAssistantAssignmentApiResponse, RevokeAssistantAssignmentApiArg>({
      query: (queryArg) => ({ url: `/v1/tenant/assistant-assignments/revoke`, method: 'POST', body: queryArg.body }),
    }),
    listSupportAccess: build.query<ListSupportAccessApiResponse, ListSupportAccessApiArg>({
      query: () => ({ url: `/v1/tenant/support-access` }),
    }),
    grantSupportAccess: build.mutation<GrantSupportAccessApiResponse, GrantSupportAccessApiArg>({
      query: (queryArg) => ({ url: `/v1/tenant/support-access`, method: 'POST', body: queryArg.body }),
    }),
    revokeSupportAccess: build.mutation<RevokeSupportAccessApiResponse, RevokeSupportAccessApiArg>({
      query: (queryArg) => ({ url: `/v1/tenant/support-access/${queryArg.id}/revoke`, method: 'POST' }),
    }),
    previewJoinCode: build.query<PreviewJoinCodeApiResponse, PreviewJoinCodeApiArg>({
      query: (queryArg) => ({ url: `/v1/join/${queryArg.code}` }),
    }),
    listJoinParentCandidates: build.query<ListJoinParentCandidatesApiResponse, ListJoinParentCandidatesApiArg>({
      query: (queryArg) => ({
        url: `/v1/join/${queryArg.code}/members`,
        params: {
          teamId: queryArg.teamId,
        },
      }),
    }),
    listMyJoinRequests: build.query<ListMyJoinRequestsApiResponse, ListMyJoinRequestsApiArg>({
      query: () => ({ url: `/v1/me/join-requests` }),
    }),
    requestJoin: build.mutation<RequestJoinApiResponse, RequestJoinApiArg>({
      query: (queryArg) => ({ url: `/v1/me/join-requests`, method: 'POST', body: queryArg.body }),
    }),
    getOrganization: build.query<GetOrganizationApiResponse, GetOrganizationApiArg>({
      query: () => ({ url: `/v1/org` }),
    }),
    updateOrganization: build.mutation<UpdateOrganizationApiResponse, UpdateOrganizationApiArg>({
      query: (queryArg) => ({ url: `/v1/org`, method: 'PATCH', body: queryArg.body }),
    }),
    rotateJoinCode: build.mutation<RotateJoinCodeApiResponse, RotateJoinCodeApiArg>({
      query: () => ({ url: `/v1/org/join-code/rotate`, method: 'POST' }),
    }),
    getOrgChart: build.query<GetOrgChartApiResponse, GetOrgChartApiArg>({
      query: () => ({ url: `/v1/org/chart` }),
    }),
    listJoinRequests: build.query<ListJoinRequestsApiResponse, ListJoinRequestsApiArg>({
      query: () => ({ url: `/v1/org/join-requests` }),
    }),
    approveJoinRequests: build.mutation<ApproveJoinRequestsApiResponse, ApproveJoinRequestsApiArg>({
      query: (queryArg) => ({ url: `/v1/org/join-requests/approve`, method: 'POST', body: queryArg.body }),
    }),
    rejectJoinRequests: build.mutation<RejectJoinRequestsApiResponse, RejectJoinRequestsApiArg>({
      query: (queryArg) => ({ url: `/v1/org/join-requests/reject`, method: 'POST', body: queryArg.body }),
    }),
    placeMember: build.mutation<PlaceMemberApiResponse, PlaceMemberApiArg>({
      query: (queryArg) => ({
        url: `/v1/org/members/${queryArg.userId}/placement`,
        method: 'PUT',
        body: queryArg.body,
      }),
    }),
    setMemberOffice: build.mutation<SetMemberOfficeApiResponse, SetMemberOfficeApiArg>({
      query: (queryArg) => ({ url: `/v1/org/members/${queryArg.userId}/office`, method: 'PUT', body: queryArg.body }),
    }),
    createTeam: build.mutation<CreateTeamApiResponse, CreateTeamApiArg>({
      query: (queryArg) => ({ url: `/v1/org/teams`, method: 'POST', body: queryArg.body }),
    }),
    updateTeam: build.mutation<UpdateTeamApiResponse, UpdateTeamApiArg>({
      query: (queryArg) => ({ url: `/v1/org/teams/${queryArg.teamId}`, method: 'PATCH', body: queryArg.body }),
    }),
    deleteTeam: build.mutation<DeleteTeamApiResponse, DeleteTeamApiArg>({
      query: (queryArg) => ({ url: `/v1/org/teams/${queryArg.teamId}`, method: 'DELETE' }),
    }),
    appointTeamLeader: build.mutation<AppointTeamLeaderApiResponse, AppointTeamLeaderApiArg>({
      query: (queryArg) => ({ url: `/v1/org/teams/${queryArg.teamId}/leader`, method: 'PUT', body: queryArg.body }),
    }),
    getOrgStats: build.query<GetOrgStatsApiResponse, GetOrgStatsApiArg>({
      query: (queryArg) => ({
        url: `/v1/org/stats`,
        params: {
          metric: queryArg.metric,
          from: queryArg['from'],
          to: queryArg.to,
          teamId: queryArg.teamId,
        },
      }),
    }),
    listInsurers: build.query<ListInsurersApiResponse, ListInsurersApiArg>({
      query: (queryArg) => ({
        url: `/v1/insurers`,
        params: {
          line: queryArg.line,
        },
      }),
    }),
    getClaimFormLayout: build.query<GetClaimFormLayoutApiResponse, GetClaimFormLayoutApiArg>({
      query: (queryArg) => ({ url: `/v1/claim-form-layouts/${queryArg.id}` }),
    }),
    getClaimFormLayoutPdf: build.query<GetClaimFormLayoutPdfApiResponse, GetClaimFormLayoutPdfApiArg>({
      query: (queryArg) => ({ url: `/v1/claim-form-layouts/${queryArg.id}/pdf` }),
    }),
    searchDiseases: build.query<SearchDiseasesApiResponse, SearchDiseasesApiArg>({
      query: (queryArg) => ({
        url: `/v1/tools/diseases`,
        params: {
          q: queryArg.q,
          page: queryArg.page,
        },
      }),
    }),
    searchDrugs: build.query<SearchDrugsApiResponse, SearchDrugsApiArg>({
      query: (queryArg) => ({
        url: `/v1/tools/drugs`,
        params: {
          q: queryArg.q,
          page: queryArg.page,
        },
      }),
    }),
    searchHospitals: build.query<SearchHospitalsApiResponse, SearchHospitalsApiArg>({
      query: (queryArg) => ({
        url: `/v1/tools/hospitals`,
        params: {
          name: queryArg.name,
          sido: queryArg.sido,
          emdong: queryArg.emdong,
          lat: queryArg.lat,
          lng: queryArg.lng,
          radius: queryArg.radius,
          page: queryArg.page,
          kind: queryArg.kind,
          dept: queryArg.dept,
        },
      }),
    }),
    searchPharmacies: build.query<SearchPharmaciesApiResponse, SearchPharmaciesApiArg>({
      query: (queryArg) => ({
        url: `/v1/tools/pharmacies`,
        params: {
          name: queryArg.name,
          sido: queryArg.sido,
          emdong: queryArg.emdong,
          lat: queryArg.lat,
          lng: queryArg.lng,
          radius: queryArg.radius,
          page: queryArg.page,
        },
      }),
    }),
    getReferenceStatus: build.query<GetReferenceStatusApiResponse, GetReferenceStatusApiArg>({
      query: () => ({ url: `/v1/tools/reference-status` }),
    }),
    listLegalDocuments: build.query<ListLegalDocumentsApiResponse, ListLegalDocumentsApiArg>({
      query: () => ({ url: `/v1/legal/documents` }),
    }),
    getLegalDocument: build.query<GetLegalDocumentApiResponse, GetLegalDocumentApiArg>({
      query: (queryArg) => ({ url: `/v1/legal/documents/${queryArg.id}` }),
    }),
    getMyLegal: build.query<GetMyLegalApiResponse, GetMyLegalApiArg>({
      query: () => ({ url: `/v1/me/legal` }),
    }),
    acceptLegalDocuments: build.mutation<AcceptLegalDocumentsApiResponse, AcceptLegalDocumentsApiArg>({
      query: (queryArg) => ({ url: `/v1/me/legal/acceptances`, method: 'POST', body: queryArg.body }),
    }),
  }),
  overrideExisting: false,
});
export { injectedRtkApi as generatedApi };
export type GetHealthApiResponse = /** status 200 Default Response */ {
  status: 'ok';
  version: string;
};
export type GetHealthApiArg = void;
export type SignupApiResponse = /** status 201 Default Response */ {
  userId: string;
  tenantId: string;
};
export type SignupApiArg = {
  body: {
    email: string;
    password: string;
    name: string;
    oauthToken?: string;
  };
};
export type SignupOrgApiResponse = /** status 201 Default Response */ {
  userId: string;
  tenantId: string;
  joinCode: string;
};
export type SignupOrgApiArg = {
  body: {
    email: string;
    password: string;
    name: string;
    oauthToken?: string;
    orgName: string;
  };
};
export type SignupJoinApiResponse = /** status 201 Default Response */ {
  userId: string;
  tenantId: string;
};
export type SignupJoinApiArg = {
  body: {
    email: string;
    password: string;
    name: string;
    oauthToken?: string;
    code: string;
    teamId?: string | null;
    parentUserId?: string | null;
  };
};
export type LoginApiResponse =
  | /** status 200 Default Response */ {
      accessToken: string;
      expiresIn: number;
    }
  | {
      mfaRequired: true;
      mfaToken: string;
    };
export type LoginApiArg = {
  body: {
    email: string;
    password: string;
  };
};
export type LoginMfaApiResponse = /** status 200 Default Response */ {
  accessToken: string;
  expiresIn: number;
};
export type LoginMfaApiArg = {
  body: {
    mfaToken: string;
    code?: string;
    recoveryCode?: string;
  };
};
export type LogoutApiResponse = unknown;
export type LogoutApiArg = void;
export type PasswordResetRequestApiResponse = unknown;
export type PasswordResetRequestApiArg = {
  body: {
    email: string;
  };
};
export type PasswordResetConfirmApiResponse = unknown;
export type PasswordResetConfirmApiArg = {
  body: {
    token: string;
    password: string;
  };
};
export type TotpSetupApiResponse = /** status 200 Default Response */ {
  secret: string;
  otpauthUri: string;
};
export type TotpSetupApiArg = void;
export type TotpConfirmApiResponse = /** status 200 Default Response */ {
  recoveryCodes: string[];
};
export type TotpConfirmApiArg = {
  body: {
    code: string;
  };
};
export type TotpStepUpApiResponse = /** status 200 Default Response */ {
  accessToken: string;
  expiresIn: number;
};
export type TotpStepUpApiArg = {
  body: {
    code: string;
  };
};
export type AcceptInvitationApiResponse = /** status 200 Default Response */ {
  tenantId: string;
};
export type AcceptInvitationApiArg = {
  body: {
    token: string;
  };
};
export type OauthProvidersApiResponse = /** status 200 Default Response */ {
  providers: ('naver' | 'kakao' | 'google' | 'apple')[];
};
export type OauthProvidersApiArg = void;
export type OauthStartApiResponse = /** status 200 Default Response */ {
  url: string;
};
export type OauthStartApiArg = {
  provider: 'naver' | 'kakao' | 'google' | 'apple';
};
export type OauthLinkStartApiResponse = /** status 200 Default Response */ {
  url: string;
};
export type OauthLinkStartApiArg = {
  provider: 'naver' | 'kakao' | 'google' | 'apple';
};
export type OauthLoginApiResponse =
  | /** status 200 Default Response */ {
      accessToken: string;
      expiresIn: number;
    }
  | {
      mfaRequired: true;
      mfaToken: string;
    }
  | {
      signupRequired: true;
      signupToken: string;
      email: string | null;
      name: string | null;
      emailTaken: boolean;
    };
export type OauthLoginApiArg = {
  provider: 'naver' | 'kakao' | 'google' | 'apple';
  body: {
    code: string;
    state: string;
  };
};
export type OauthLinkApiResponse = unknown;
export type OauthLinkApiArg = {
  provider: 'naver' | 'kakao' | 'google' | 'apple';
  body: {
    code: string;
    state: string;
  };
};
export type OauthIdentitiesApiResponse = /** status 200 Default Response */ {
  items: {
    provider: 'naver' | 'kakao' | 'google' | 'apple';
    email: string | null;
    linkedAt: string;
  }[];
};
export type OauthIdentitiesApiArg = void;
export type OauthUnlinkApiResponse = unknown;
export type OauthUnlinkApiArg = {
  provider: 'naver' | 'kakao' | 'google' | 'apple';
};
export type GetMeApiResponse = /** status 200 Default Response */ {
  user: {
    id: string;
    email: string;
    name: string;
    phone: string | null;
  };
  activeTenantId: string | null;
  memberships: {
    tenantId: string;
    tenantName: string;
    kind: string;
    role: 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
  }[];
  security: {
    totpEnabled: boolean;
    keySetupDoneAt: string | null;
    sessionDeviceId: string | null;
    mfaAt: number | null;
  };
  legalPending: boolean;
};
export type GetMeApiArg = void;
export type UpdateMyProfileApiResponse = /** status 200 Default Response */ {
  phone: string | null;
};
export type UpdateMyProfileApiArg = {
  body: {
    phone: string | null;
  };
};
export type SwitchTenantApiResponse = /** status 200 Default Response */ {
  accessToken: string;
  expiresIn: number;
};
export type SwitchTenantApiArg = {
  body: {
    tenantId: string;
  };
};
export type GetFeaturesApiResponse = /** status 200 Default Response */ {
  features: {
    [key: string]: boolean;
  };
};
export type GetFeaturesApiArg = void;
export type ListMembersApiResponse = /** status 200 Default Response */ {
  members: {
    userId: string;
    name: string;
    email: string;
    role: 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
    status: string;
  }[];
};
export type ListMembersApiArg = void;
export type ChangeMemberRoleApiResponse = /** status 200 Default Response */ {
  userId: string;
  role: 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
};
export type ChangeMemberRoleApiArg = {
  userId: string;
  body: {
    role: 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
  };
};
export type CreateInvitationApiResponse = /** status 201 Default Response */ {
  invitationId: string;
  expiresAt: string;
  mailSent: boolean;
};
export type CreateInvitationApiArg = {
  body: {
    email: string;
    role: 'admin' | 'planner' | 'assistant';
  };
};
export type ListAuditApiResponse = /** status 200 Default Response */ {
  items: {
    id: number;
    action: string;
    actorType: string;
    actorId: string | null;
    entityType: string | null;
    entityId: string | null;
    at: string;
    meta: {
      [key: string]: unknown;
    };
  }[];
  nextBefore: number | null;
};
export type ListAuditApiArg = {
  before?: number;
  limit?: number;
};
export type ListCustomersApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    name: string;
    phone: string | null;
    birthDate: string | null;
    gender: ('M' | 'F') | null;
    rrnMasked: string;
    ownerUserId: string;
    updatedAt: string;
  }[];
  total: number;
};
export type ListCustomersApiArg = {
  q?: string;
  ownerUserId?: string;
  sort?: 'name' | 'recent';
  limit?: number;
  offset?: number;
};
export type CreateCustomerApiResponse = /** status 201 Default Response */ {
  id: string;
  ownerUserId: string;
  createdByUserId: string;
  customerType: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: ('M' | 'F') | null;
  rrnMasked: string;
  rrnStored: boolean;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  drivingType: ('commercial' | 'private' | 'none') | null;
  memo: string | null;
  medicalNote: string | null;
  medicalNoteLegacy: boolean;
  createdVia: string;
  version: number;
  updatedAt: string;
};
export type CreateCustomerApiArg = {
  body: {
    id?: string;
    fields: {
      [key: string]: unknown;
    };
    ownerUserId?: string;
    allowDuplicate?: boolean;
    createdVia?: 'manual' | 'excel';
  };
};
export type ListCustomerOverviewApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    name: string;
    phone: string | null;
    birthDate: string | null;
    gender: ('M' | 'F') | null;
    rrnMasked: string;
    ownerUserId: string;
    updatedAt: string;
    lookup: {
      state: 'none' | 'waiting' | 'arrived' | 'done';
      expiresAt: string | null;
      submittedAt: string | null;
    };
    nextConsultAt: string | null;
    openClaim: {
      id: string;
      claimNo: number;
      status: string;
      targetCount: number;
      signExpiresAt: string | null;
    } | null;
  }[];
  total: number;
};
export type ListCustomerOverviewApiArg = {
  q?: string;
  lookup?: 'none' | 'waiting' | 'arrived' | 'done';
  next?: 'today' | 'week' | 'scheduled' | 'none';
  sort?: 'name' | 'recent' | 'next';
  limit?: number;
  offset?: number;
};
export type GetCustomerApiResponse = /** status 200 Default Response */ {
  id: string;
  ownerUserId: string;
  createdByUserId: string;
  customerType: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: ('M' | 'F') | null;
  rrnMasked: string;
  rrnStored: boolean;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  drivingType: ('commercial' | 'private' | 'none') | null;
  memo: string | null;
  medicalNote: string | null;
  medicalNoteLegacy: boolean;
  createdVia: string;
  version: number;
  updatedAt: string;
};
export type GetCustomerApiArg = {
  id: string;
};
export type UpdateCustomerApiResponse = /** status 200 Default Response */ {
  id: string;
  ownerUserId: string;
  createdByUserId: string;
  customerType: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: ('M' | 'F') | null;
  rrnMasked: string;
  rrnStored: boolean;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  drivingType: ('commercial' | 'private' | 'none') | null;
  memo: string | null;
  medicalNote: string | null;
  medicalNoteLegacy: boolean;
  createdVia: string;
  version: number;
  updatedAt: string;
};
export type UpdateCustomerApiArg = {
  id: string;
  body: {
    version: number;
    fields: {
      [key: string]: unknown;
    };
  };
};
export type DeleteCustomerApiResponse = unknown;
export type DeleteCustomerApiArg = {
  id: string;
};
export type PutCustomerMedicalNoteApiResponse = /** status 200 Default Response */ {
  id: string;
  ownerUserId: string;
  createdByUserId: string;
  customerType: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: ('M' | 'F') | null;
  rrnMasked: string;
  rrnStored: boolean;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  drivingType: ('commercial' | 'private' | 'none') | null;
  memo: string | null;
  medicalNote: string | null;
  medicalNoteLegacy: boolean;
  createdVia: string;
  version: number;
  updatedAt: string;
};
export type PutCustomerMedicalNoteApiArg = {
  id: string;
  body: {
    version: number;
    medicalNote: string | null;
  };
};
export type ListClaimTemplatesApiResponse = /** status 200 Default Response */ {
  items: {
    line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
    version: number;
    schema: {
      [key: string]: unknown;
    };
  }[];
};
export type ListClaimTemplatesApiArg = void;
export type ListClaimsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    claimNo: number;
    line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
    status:
      | 'draft'
      | 'awaiting_signature'
      | 'signed'
      | 'document_ready'
      | 'sending'
      | 'sent'
      | 'partially_failed'
      | 'failed'
      | 'canceled';
    tab: string | null;
    insuredName: string;
    insuredCustomerId: string | null;
    ownerUserId: string;
    targetCount: number;
    insurerNames: string[];
    channel: ('self_manual' | 'popbill_fax') | null;
    createdAt: string;
    updatedAt: string;
    attachmentCount: number;
    signExpiresAt: string | null;
    failedInsurerNames: string[];
    faxResultCode: number | null;
    failedAt: string | null;
  }[];
  total: number;
  tabCounts: {
    all: number;
    drafting: number;
    untact: number;
    failed: number;
    completed: number;
  };
  statusCounts: {
    draft: number;
    awaiting_signature: number;
    signed: number;
    document_ready: number;
    sending: number;
    sent: number;
    partially_failed: number;
    failed: number;
    canceled: number;
  };
};
export type ListClaimsApiArg = {
  tab?: 'all' | 'drafting' | 'untact' | 'failed' | 'completed';
  customerId?: string;
  q?: string;
  line?: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  insurerId?: number;
  days?: number;
  sort?: 'date' | 'name' | 'line' | 'insurer' | 'status' | 'channel';
  dir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
};
export type CreateClaimApiResponse = /** status 201 Default Response */ {
  id: string;
  claimNo: number;
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  status:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: ('self_manual' | 'popbill_fax') | null;
  createdAt: string;
  updatedAt: string;
  templateId: string;
  templateVersion: number;
  templateSchema: {
    [key: string]: unknown;
  };
  templateReviewRequired: boolean;
  signMode: 'in_person' | 'untact';
  source: string;
  reclaimOfId: string | null;
  accidentType: ('disease' | 'injury' | 'traffic') | null;
  accidentDate: string | null;
  values: {
    [key: string]: unknown;
  };
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: number | null;
  paidAt: string | null;
  version: number;
  targets: {
    seq: number;
    insurerId: number;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
    formLayoutId: string | null;
  }[];
};
export type CreateClaimApiArg = {
  body: {
    signMode: 'in_person' | 'untact';
    insuredCustomerId?: string | null;
    insuredName: string;
    accidentType?: ('disease' | 'injury' | 'traffic') | null;
    accidentDate?: string | null;
    insuredIsMinor?: boolean;
    values?: {
      [key: string]: unknown;
    };
    valuesEnc?: string | null;
    dataKey?: {
      id: string;
      generation: number;
      wraps: {
        deviceKeyId: string;
        alg: string;
        enc: string;
        wrappedDek: string;
      }[];
    };
    line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
    templateVersion?: number;
    ownerUserId?: string;
  };
};
export type ListUrgentClaimsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    claimNo: number;
    line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
    status:
      | 'draft'
      | 'awaiting_signature'
      | 'signed'
      | 'document_ready'
      | 'sending'
      | 'sent'
      | 'partially_failed'
      | 'failed'
      | 'canceled';
    tab: string | null;
    insuredName: string;
    insuredCustomerId: string | null;
    ownerUserId: string;
    targetCount: number;
    insurerNames: string[];
    channel: ('self_manual' | 'popbill_fax') | null;
    createdAt: string;
    updatedAt: string;
    attachmentCount: number;
    signExpiresAt: string | null;
    failedInsurerNames: string[];
    faxResultCode: number | null;
    failedAt: string | null;
  }[];
  max: number;
};
export type ListUrgentClaimsApiArg = void;
export type ExportClaimsApiResponse = /** status 200 Default Response */ {
  rows: (string | number)[][];
};
export type ExportClaimsApiArg = {
  tab?: 'all' | 'drafting' | 'untact' | 'failed' | 'completed';
};
export type CheckClaimsBulkSendApiResponse = /** status 200 Default Response */ {
  send: {
    id: string;
    claimNo: number;
    insuredName: string;
    status: string;
    targetCount: number;
  }[];
  retry: {
    id: string;
    claimNo: number;
    insuredName: string;
    status: string;
    targetCount: number;
  }[];
  skipped: {
    id: string;
    claimNo: number;
    insuredName: string;
    status: string;
    targetCount: number;
    reason: 'deleted' | 'no_permission' | 'not_ready' | 'no_target' | 'over_limit';
  }[];
  targetCount: number;
  max: number;
};
export type CheckClaimsBulkSendApiArg = {
  body: {
    ids: string[];
  };
};
export type GetClaimApiResponse = /** status 200 Default Response */ {
  id: string;
  claimNo: number;
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  status:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: ('self_manual' | 'popbill_fax') | null;
  createdAt: string;
  updatedAt: string;
  templateId: string;
  templateVersion: number;
  templateSchema: {
    [key: string]: unknown;
  };
  templateReviewRequired: boolean;
  signMode: 'in_person' | 'untact';
  source: string;
  reclaimOfId: string | null;
  accidentType: ('disease' | 'injury' | 'traffic') | null;
  accidentDate: string | null;
  values: {
    [key: string]: unknown;
  };
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: number | null;
  paidAt: string | null;
  version: number;
  targets: {
    seq: number;
    insurerId: number;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
    formLayoutId: string | null;
  }[];
};
export type GetClaimApiArg = {
  id: string;
};
export type UpdateClaimApiResponse = /** status 200 Default Response */ {
  id: string;
  claimNo: number;
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  status:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: ('self_manual' | 'popbill_fax') | null;
  createdAt: string;
  updatedAt: string;
  templateId: string;
  templateVersion: number;
  templateSchema: {
    [key: string]: unknown;
  };
  templateReviewRequired: boolean;
  signMode: 'in_person' | 'untact';
  source: string;
  reclaimOfId: string | null;
  accidentType: ('disease' | 'injury' | 'traffic') | null;
  accidentDate: string | null;
  values: {
    [key: string]: unknown;
  };
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: number | null;
  paidAt: string | null;
  version: number;
  targets: {
    seq: number;
    insurerId: number;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
    formLayoutId: string | null;
  }[];
  effects: {
    invalidatedSignatures: number;
    revokedLinks: number;
  };
};
export type UpdateClaimApiArg = {
  id: string;
  body: {
    signMode: 'in_person' | 'untact';
    insuredCustomerId?: string | null;
    insuredName: string;
    accidentType?: ('disease' | 'injury' | 'traffic') | null;
    accidentDate?: string | null;
    insuredIsMinor?: boolean;
    values: {
      [key: string]: unknown;
    };
    valuesEnc?: string | null;
    dataKey?: {
      id: string;
      generation: number;
      wraps: {
        deviceKeyId: string;
        alg: string;
        enc: string;
        wrappedDek: string;
      }[];
    };
    version: number;
    revertToDraft?: boolean;
    memo?: string | null;
  };
};
export type DeleteClaimApiResponse = unknown;
export type DeleteClaimApiArg = {
  id: string;
};
export type SetClaimNotesApiResponse = /** status 200 Default Response */ {
  id: string;
  claimNo: number;
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  status:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: ('self_manual' | 'popbill_fax') | null;
  createdAt: string;
  updatedAt: string;
  templateId: string;
  templateVersion: number;
  templateSchema: {
    [key: string]: unknown;
  };
  templateReviewRequired: boolean;
  signMode: 'in_person' | 'untact';
  source: string;
  reclaimOfId: string | null;
  accidentType: ('disease' | 'injury' | 'traffic') | null;
  accidentDate: string | null;
  values: {
    [key: string]: unknown;
  };
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: number | null;
  paidAt: string | null;
  version: number;
  targets: {
    seq: number;
    insurerId: number;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
    formLayoutId: string | null;
  }[];
};
export type SetClaimNotesApiArg = {
  id: string;
  body: {
    version: number;
    memo?: string;
    paidAmountKrw?: number | null;
    paidAt?: string | null;
  };
};
export type SetClaimTargetsApiResponse = /** status 200 Default Response */ {
  id: string;
  claimNo: number;
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  status:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: ('self_manual' | 'popbill_fax') | null;
  createdAt: string;
  updatedAt: string;
  templateId: string;
  templateVersion: number;
  templateSchema: {
    [key: string]: unknown;
  };
  templateReviewRequired: boolean;
  signMode: 'in_person' | 'untact';
  source: string;
  reclaimOfId: string | null;
  accidentType: ('disease' | 'injury' | 'traffic') | null;
  accidentDate: string | null;
  values: {
    [key: string]: unknown;
  };
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: number | null;
  paidAt: string | null;
  version: number;
  targets: {
    seq: number;
    insurerId: number;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
    formLayoutId: string | null;
  }[];
};
export type SetClaimTargetsApiArg = {
  id: string;
  body: {
    targets: {
      insurerId: number;
      isGroupInsurance?: boolean;
    }[];
  };
};
export type TransitionClaimApiResponse = /** status 200 Default Response */ {
  id: string;
  claimNo: number;
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  status:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: ('self_manual' | 'popbill_fax') | null;
  createdAt: string;
  updatedAt: string;
  templateId: string;
  templateVersion: number;
  templateSchema: {
    [key: string]: unknown;
  };
  templateReviewRequired: boolean;
  signMode: 'in_person' | 'untact';
  source: string;
  reclaimOfId: string | null;
  accidentType: ('disease' | 'injury' | 'traffic') | null;
  accidentDate: string | null;
  values: {
    [key: string]: unknown;
  };
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: number | null;
  paidAt: string | null;
  version: number;
  targets: {
    seq: number;
    insurerId: number;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
    formLayoutId: string | null;
  }[];
};
export type TransitionClaimApiArg = {
  id: string;
  body: {
    to: 'draft' | 'awaiting_signature' | 'signed' | 'sending' | 'canceled';
    version: number;
  };
};
export type ReclaimClaimApiResponse = /** status 201 Default Response */ {
  id: string;
  claimNo: number;
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
  status:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: ('self_manual' | 'popbill_fax') | null;
  createdAt: string;
  updatedAt: string;
  templateId: string;
  templateVersion: number;
  templateSchema: {
    [key: string]: unknown;
  };
  templateReviewRequired: boolean;
  signMode: 'in_person' | 'untact';
  source: string;
  reclaimOfId: string | null;
  accidentType: ('disease' | 'injury' | 'traffic') | null;
  accidentDate: string | null;
  values: {
    [key: string]: unknown;
  };
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: number | null;
  paidAt: string | null;
  version: number;
  targets: {
    seq: number;
    insurerId: number;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
    formLayoutId: string | null;
  }[];
};
export type ReclaimClaimApiArg = {
  id: string;
};
export type SendClaimFaxApiResponse =
  | /** status 200 Default Response */ {
      transmission: {
        id: string;
        claimTargetId: string;
        channel: 'self_manual' | 'popbill_fax';
        requestNo: string;
        status: 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
        attempt: number;
        receiverNumber: string | null;
        note: string | null;
        evidenceFileId: string | null;
        vendorResultCode: number | null;
        recordedAt: string;
      };
      replayed: boolean;
      targetStatus: 'pending' | 'document_ready' | 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
      claimStatus:
        | 'draft'
        | 'awaiting_signature'
        | 'signed'
        | 'document_ready'
        | 'sending'
        | 'sent'
        | 'partially_failed'
        | 'failed'
        | 'canceled';
    }
  | /** status 201 Default Response */ {
      transmission: {
        id: string;
        claimTargetId: string;
        channel: 'self_manual' | 'popbill_fax';
        requestNo: string;
        status: 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
        attempt: number;
        receiverNumber: string | null;
        note: string | null;
        evidenceFileId: string | null;
        vendorResultCode: number | null;
        recordedAt: string;
      };
      replayed: boolean;
      targetStatus: 'pending' | 'document_ready' | 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
      claimStatus:
        | 'draft'
        | 'awaiting_signature'
        | 'signed'
        | 'document_ready'
        | 'sending'
        | 'sent'
        | 'partially_failed'
        | 'failed'
        | 'canceled';
    }
  | /** status 202 Default Response */ {
      transmission: {
        id: string;
        claimTargetId: string;
        channel: 'self_manual' | 'popbill_fax';
        requestNo: string;
        status: 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
        attempt: number;
        receiverNumber: string | null;
        note: string | null;
        evidenceFileId: string | null;
        vendorResultCode: number | null;
        recordedAt: string;
      };
      replayed: boolean;
      targetStatus: 'pending' | 'document_ready' | 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
      claimStatus:
        | 'draft'
        | 'awaiting_signature'
        | 'signed'
        | 'document_ready'
        | 'sending'
        | 'sent'
        | 'partially_failed'
        | 'failed'
        | 'canceled';
    };
export type SendClaimFaxApiArg = {
  requestNo: string;
  targetId: string;
};
export type RecordDeliveryOutcomeApiResponse =
  | /** status 200 Default Response */ {
      transmission: {
        id: string;
        claimTargetId: string;
        channel: 'self_manual' | 'popbill_fax';
        requestNo: string;
        status: 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
        attempt: number;
        receiverNumber: string | null;
        note: string | null;
        evidenceFileId: string | null;
        vendorResultCode: number | null;
        recordedAt: string;
      };
      replayed: boolean;
      targetStatus: 'pending' | 'document_ready' | 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
      claimStatus:
        | 'draft'
        | 'awaiting_signature'
        | 'signed'
        | 'document_ready'
        | 'sending'
        | 'sent'
        | 'partially_failed'
        | 'failed'
        | 'canceled';
    }
  | /** status 201 Default Response */ {
      transmission: {
        id: string;
        claimTargetId: string;
        channel: 'self_manual' | 'popbill_fax';
        requestNo: string;
        status: 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
        attempt: number;
        receiverNumber: string | null;
        note: string | null;
        evidenceFileId: string | null;
        vendorResultCode: number | null;
        recordedAt: string;
      };
      replayed: boolean;
      targetStatus: 'pending' | 'document_ready' | 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
      claimStatus:
        | 'draft'
        | 'awaiting_signature'
        | 'signed'
        | 'document_ready'
        | 'sending'
        | 'sent'
        | 'partially_failed'
        | 'failed'
        | 'canceled';
    };
export type RecordDeliveryOutcomeApiArg = {
  targetId: string;
  body: {
    requestNo: string;
    channel?: 'self_manual';
    outcome: 'delivered' | 'failed';
    receiverNumber?: string | null;
    note?: string | null;
    evidenceFileId?: string | null;
  };
};
export type GetClaimDeliveryApiResponse = /** status 200 Default Response */ {
  claimId: string;
  claimStatus:
    | 'draft'
    | 'awaiting_signature'
    | 'signed'
    | 'document_ready'
    | 'sending'
    | 'sent'
    | 'partially_failed'
    | 'failed'
    | 'canceled';
  faxAutoSend: boolean;
  summary: {
    total: number;
    delivered: number;
    failed: number;
    canceled: number;
    inProgress: number;
  };
  targets: {
    claimTargetId: string;
    seq: number;
    insurerId: number;
    status: 'pending' | 'document_ready' | 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
    documentFileId: string | null;
    transmissions: {
      id: string;
      claimTargetId: string;
      channel: 'self_manual' | 'popbill_fax';
      requestNo: string;
      status: 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
      attempt: number;
      receiverNumber: string | null;
      note: string | null;
      evidenceFileId: string | null;
      vendorResultCode: number | null;
      recordedAt: string;
    }[];
  }[];
};
export type GetClaimDeliveryApiArg = {
  claimId: string;
};
export type GetFaxSettingApiResponse = /** status 200 Default Response */ {
  available: boolean;
  configured: boolean;
  linkId: string | null;
  corpNum: string | null;
  senderNumber: string | null;
  testMode: boolean;
  updatedAt: string | null;
};
export type GetFaxSettingApiArg = void;
export type SaveFaxSettingApiResponse = /** status 200 Default Response */ {
  available: boolean;
  configured: boolean;
  linkId: string | null;
  corpNum: string | null;
  senderNumber: string | null;
  testMode: boolean;
  updatedAt: string | null;
};
export type SaveFaxSettingApiArg = {
  body: {
    linkId: string;
    secretKey?: string;
    corpNum: string;
    senderNumber: string;
    testMode: boolean;
  };
};
export type DeleteFaxSettingApiResponse = unknown;
export type DeleteFaxSettingApiArg = void;
export type ListRelationsApiResponse = /** status 200 Default Response */ {
  items: {
    relatedCustomerId: string;
    relatedName: string;
    relationCode:
      | '\uBCF8\uC778'
      | '\uBC30\uC6B0\uC790'
      | '\uBD80'
      | '\uBAA8'
      | '\uBD80\uBAA8'
      | '\uC790\uB140'
      | '\uD615\uC81C\uC790\uB9E4'
      | '\uAC00\uC871'
      | '\uC9C0\uC778'
      | '\uC18C\uAC1C'
      | '\uAE30\uD0C0';
  }[];
};
export type ListRelationsApiArg = {
  id: string;
};
export type AddRelationApiResponse = /** status 201 Default Response */ {
  relatedCustomerId: string;
  relatedName: string;
  relationCode:
    | '\uBCF8\uC778'
    | '\uBC30\uC6B0\uC790'
    | '\uBD80'
    | '\uBAA8'
    | '\uBD80\uBAA8'
    | '\uC790\uB140'
    | '\uD615\uC81C\uC790\uB9E4'
    | '\uAC00\uC871'
    | '\uC9C0\uC778'
    | '\uC18C\uAC1C'
    | '\uAE30\uD0C0';
};
export type AddRelationApiArg = {
  id: string;
  body: {
    relatedCustomerId: string;
    relationCode:
      | '\uBCF8\uC778'
      | '\uBC30\uC6B0\uC790'
      | '\uBD80'
      | '\uBAA8'
      | '\uBD80\uBAA8'
      | '\uC790\uB140'
      | '\uD615\uC81C\uC790\uB9E4'
      | '\uAC00\uC871'
      | '\uC9C0\uC778'
      | '\uC18C\uAC1C'
      | '\uAE30\uD0C0';
  };
};
export type RemoveRelationApiResponse = unknown;
export type RemoveRelationApiArg = {
  id: string;
  relatedId: string;
};
export type ListPoliciesApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    customerId: string;
    insurerId: number | null;
    line: string | null;
    productName: string;
    policyNumber: string | null;
    contractorCustomerId: string | null;
    contractorName: string | null;
    insuredCustomerId: string | null;
    insuredName: string | null;
    premiumKrw: number | null;
    contractDate: string | null;
    endTermCode: string | null;
    endTermText: string | null;
    paymentTermCode: string | null;
    paymentTermText: string | null;
    certificate: {
      fileId: string;
      mime: string;
    } | null;
    contractStatus: 'existing' | 'planned' | 'new';
    keepStatus: 'in_force' | 'lapsed' | 'terminated';
    insurerName: string | null;
    riders:
      | {
          name: string;
          category: string | null;
          amountKrw: number | null;
        }[]
      | null;
    version: number;
    status: string;
    maturityDate: string | null;
    maturingSoon: boolean;
  }[];
  monthlyPremiumKrw: number;
  unknownCount: number;
};
export type ListPoliciesApiArg = {
  id: string;
};
export type CreatePolicyApiResponse = /** status 201 Default Response */ {
  id: string;
  customerId: string;
  insurerId: number | null;
  line: string | null;
  productName: string;
  policyNumber: string | null;
  contractorCustomerId: string | null;
  contractorName: string | null;
  insuredCustomerId: string | null;
  insuredName: string | null;
  premiumKrw: number | null;
  contractDate: string | null;
  endTermCode: string | null;
  endTermText: string | null;
  paymentTermCode: string | null;
  paymentTermText: string | null;
  certificate: {
    fileId: string;
    mime: string;
  } | null;
  contractStatus: 'existing' | 'planned' | 'new';
  keepStatus: 'in_force' | 'lapsed' | 'terminated';
  insurerName: string | null;
  riders:
    | {
        name: string;
        category: string | null;
        amountKrw: number | null;
      }[]
    | null;
  version: number;
};
export type CreatePolicyApiArg = {
  id: string;
  body: {
    insurerId?: number | null;
    line?: string | null;
    productName: string;
    policyNumber?: string | null;
    contractorCustomerId?: string | null;
    contractorName?: string | null;
    insuredCustomerId?: string | null;
    insuredName?: string | null;
    premium?: string | number | null;
    contractDate?: string | null;
    endTermCode?: string | null;
    endTermText?: string | null;
    paymentTermCode?: string | null;
    paymentTermText?: string | null;
    contractStatus?: 'existing' | 'planned' | 'new';
    keepStatus?: 'in_force' | 'lapsed' | 'terminated';
    insurerName?: string | null;
    riders?:
      | {
          name: string;
          category: string | null;
          amountKrw: number | null;
        }[]
      | null;
  };
};
export type UpdatePolicyApiResponse = /** status 200 Default Response */ {
  id: string;
  customerId: string;
  insurerId: number | null;
  line: string | null;
  productName: string;
  policyNumber: string | null;
  contractorCustomerId: string | null;
  contractorName: string | null;
  insuredCustomerId: string | null;
  insuredName: string | null;
  premiumKrw: number | null;
  contractDate: string | null;
  endTermCode: string | null;
  endTermText: string | null;
  paymentTermCode: string | null;
  paymentTermText: string | null;
  certificate: {
    fileId: string;
    mime: string;
  } | null;
  contractStatus: 'existing' | 'planned' | 'new';
  keepStatus: 'in_force' | 'lapsed' | 'terminated';
  insurerName: string | null;
  riders:
    | {
        name: string;
        category: string | null;
        amountKrw: number | null;
      }[]
    | null;
  version: number;
};
export type UpdatePolicyApiArg = {
  id: string;
  body: {
    insurerId?: number | null;
    line?: string | null;
    productName: string;
    policyNumber?: string | null;
    contractorCustomerId?: string | null;
    contractorName?: string | null;
    insuredCustomerId?: string | null;
    insuredName?: string | null;
    premium?: string | number | null;
    contractDate?: string | null;
    endTermCode?: string | null;
    endTermText?: string | null;
    paymentTermCode?: string | null;
    paymentTermText?: string | null;
    contractStatus?: 'existing' | 'planned' | 'new';
    keepStatus?: 'in_force' | 'lapsed' | 'terminated';
    insurerName?: string | null;
    riders?:
      | {
          name: string;
          category: string | null;
          amountKrw: number | null;
        }[]
      | null;
    version: number;
  };
};
export type DeletePolicyApiResponse = unknown;
export type DeletePolicyApiArg = {
  id: string;
};
export type SetPolicyCertificateApiResponse = /** status 200 Default Response */ {
  id: string;
  customerId: string;
  insurerId: number | null;
  line: string | null;
  productName: string;
  policyNumber: string | null;
  contractorCustomerId: string | null;
  contractorName: string | null;
  insuredCustomerId: string | null;
  insuredName: string | null;
  premiumKrw: number | null;
  contractDate: string | null;
  endTermCode: string | null;
  endTermText: string | null;
  paymentTermCode: string | null;
  paymentTermText: string | null;
  certificate: {
    fileId: string;
    mime: string;
  } | null;
  contractStatus: 'existing' | 'planned' | 'new';
  keepStatus: 'in_force' | 'lapsed' | 'terminated';
  insurerName: string | null;
  riders:
    | {
        name: string;
        category: string | null;
        amountKrw: number | null;
      }[]
    | null;
  version: number;
};
export type SetPolicyCertificateApiArg = {
  id: string;
  body: {
    version: number;
    fileId: string | null;
  };
};
export type ListConsultationsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    tenantId: string;
    plannerUserId: string;
    customerId: string | null;
    customerName: string;
    phone: string | null;
    stage: 'phone' | 'first_meeting' | 'info_gathering' | 'proposal' | 'contract' | 'policy_delivery' | 'other';
    status: 'scheduled' | 'done' | 'canceled';
    at: string;
    memo: string;
    placeAddress: string | null;
    placeDetail: string | null;
    remindMinutes: number | null;
    version: number;
  }[];
};
export type ListConsultationsApiArg = {
  from?: string;
  to?: string;
  customerId?: string;
};
export type CreateConsultationApiResponse = /** status 201 Default Response */ {
  id: string;
  tenantId: string;
  plannerUserId: string;
  customerId: string | null;
  customerName: string;
  phone: string | null;
  stage: 'phone' | 'first_meeting' | 'info_gathering' | 'proposal' | 'contract' | 'policy_delivery' | 'other';
  status: 'scheduled' | 'done' | 'canceled';
  at: string;
  memo: string;
  placeAddress: string | null;
  placeDetail: string | null;
  remindMinutes: number | null;
  version: number;
};
export type CreateConsultationApiArg = {
  body: {
    plannerUserId?: string;
    customerId?: string | null;
    customerName: string;
    phone?: string | null;
    stage: 'phone' | 'first_meeting' | 'info_gathering' | 'proposal' | 'contract' | 'policy_delivery' | 'other';
    at: string;
    memo?: string;
    placeAddress?: string | null;
    placeDetail?: string | null;
    remindMinutes?: (10 | 30 | 60 | 1440) | null;
  };
};
export type UpdateConsultationApiResponse = /** status 200 Default Response */ {
  id: string;
  tenantId: string;
  plannerUserId: string;
  customerId: string | null;
  customerName: string;
  phone: string | null;
  stage: 'phone' | 'first_meeting' | 'info_gathering' | 'proposal' | 'contract' | 'policy_delivery' | 'other';
  status: 'scheduled' | 'done' | 'canceled';
  at: string;
  memo: string;
  placeAddress: string | null;
  placeDetail: string | null;
  remindMinutes: number | null;
  version: number;
};
export type UpdateConsultationApiArg = {
  id: string;
  body: {
    customerId?: string | null;
    customerName: string;
    phone?: string | null;
    stage: 'phone' | 'first_meeting' | 'info_gathering' | 'proposal' | 'contract' | 'policy_delivery' | 'other';
    at: string;
    memo?: string;
    placeAddress?: string | null;
    placeDetail?: string | null;
    remindMinutes?: (10 | 30 | 60 | 1440) | null;
    version: number;
  };
};
export type DeleteConsultationApiResponse = unknown;
export type DeleteConsultationApiArg = {
  id: string;
};
export type SetConsultationStatusApiResponse = /** status 200 Default Response */ {
  id: string;
  tenantId: string;
  plannerUserId: string;
  customerId: string | null;
  customerName: string;
  phone: string | null;
  stage: 'phone' | 'first_meeting' | 'info_gathering' | 'proposal' | 'contract' | 'policy_delivery' | 'other';
  status: 'scheduled' | 'done' | 'canceled';
  at: string;
  memo: string;
  placeAddress: string | null;
  placeDetail: string | null;
  remindMinutes: number | null;
  version: number;
};
export type SetConsultationStatusApiArg = {
  id: string;
  body: {
    status: 'scheduled' | 'done' | 'canceled';
    version: number;
  };
};
export type GetScheduleSourcesApiResponse = /** status 200 Default Response */ {
  customers: {
    id: string;
    tenantId: string;
    ownerUserId: string;
    name: string;
    phone: string | null;
    birthDate: string | null;
  }[];
  policies: {
    policyId: string;
    customerId: string;
    productName: string;
    endDate: string;
  }[];
  consultations: {
    id: string;
    tenantId: string;
    plannerUserId: string;
    customerId: string | null;
    customerName: string;
    phone: string | null;
    stage: 'phone' | 'first_meeting' | 'info_gathering' | 'proposal' | 'contract' | 'policy_delivery' | 'other';
    status: 'scheduled' | 'done' | 'canceled';
    at: string;
    memo: string;
    placeAddress: string | null;
    placeDetail: string | null;
    remindMinutes: number | null;
    version: number;
  }[];
};
export type GetScheduleSourcesApiArg = {
  from: string;
  to: string;
};
export type GetPerformanceSourcesApiResponse = /** status 200 Default Response */ {
  members: {
    userId: string;
    tenantId: string;
    name: string;
    role: 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
    teamId: string | null;
    active: boolean;
  }[];
  teams: {
    id: string;
    tenantId: string;
    name: string;
    leaderUserId: string | null;
  }[];
  assignedPlannerIds: string[];
  contracts: {
    id: string;
    tenantId: string;
    plannerUserId: string;
    customerId: string;
    status: 'in_force' | 'lapsed' | 'terminated';
    monthlyPremium: number;
    contractDate: string;
    insurerName: string | null;
    productName: string;
  }[];
  targets: {
    userId: string;
    month: string;
    premium: number;
  }[];
  team: {
    id: string;
    name: string;
    lead: boolean;
    rows: {
      userId: string | null;
      month: string;
      count: number;
      premium: number;
      lostCount: number;
    }[];
  } | null;
};
export type GetPerformanceSourcesApiArg = {
  month?: string;
};
export type SetPerformanceTargetApiResponse = unknown;
export type SetPerformanceTargetApiArg = {
  month: string;
  body: {
    premium: number | null;
  };
};
export type GetPlannerProfileApiResponse = /** status 200 Default Response */ {
  name: string;
  email: string;
  orgName: string;
  teamName: string | null;
  title: string | null;
  phone: string | null;
  fax: string | null;
  officeAddress: string | null;
  intro: string | null;
  specialties: string[];
  careers: {
    year: number;
    text: string;
  }[];
  photo: string | null;
  cardSlug: string | null;
  insurerCodes: {
    insurerId: number;
    insurerName: string;
    lines: string[];
    code: string;
  }[];
};
export type GetPlannerProfileApiArg = void;
export type UpdatePlannerProfileApiResponse = /** status 200 Default Response */ {
  name: string;
  email: string;
  orgName: string;
  teamName: string | null;
  title: string | null;
  phone: string | null;
  fax: string | null;
  officeAddress: string | null;
  intro: string | null;
  specialties: string[];
  careers: {
    year: number;
    text: string;
  }[];
  photo: string | null;
  cardSlug: string | null;
  insurerCodes: {
    insurerId: number;
    insurerName: string;
    lines: string[];
    code: string;
  }[];
};
export type UpdatePlannerProfileApiArg = {
  body: {
    title: string | null;
    phone: string | null;
    fax: string | null;
    officeAddress: string | null;
    intro: string | null;
    specialties: string[];
    careers: {
      year: number;
      text: string;
    }[];
  };
};
export type PutPlannerPhotoApiResponse = unknown;
export type PutPlannerPhotoApiArg = {
  body: {
    mime: 'image/jpeg' | 'image/png' | 'image/webp';
    data: string;
  };
};
export type DeletePlannerPhotoApiResponse = unknown;
export type DeletePlannerPhotoApiArg = void;
export type SetPlannerCardApiResponse = /** status 200 Default Response */ {
  cardSlug: string | null;
};
export type SetPlannerCardApiArg = {
  body: {
    enabled: boolean;
  };
};
export type PutPlannerInsurerCodeApiResponse = unknown;
export type PutPlannerInsurerCodeApiArg = {
  insurerId: number;
  body: {
    code: string;
  };
};
export type DeletePlannerInsurerCodeApiResponse = unknown;
export type DeletePlannerInsurerCodeApiArg = {
  insurerId: number;
};
export type GetPushConfigApiResponse = /** status 200 Default Response */ {
  available: boolean;
  publicKey: string | null;
};
export type GetPushConfigApiArg = void;
export type CheckPushSubscriptionApiResponse = /** status 200 Default Response */ {
  registered: boolean;
};
export type CheckPushSubscriptionApiArg = {
  body: {
    endpoint: string;
    p256dh: string;
    auth: string;
  };
};
export type PutPushSubscriptionApiResponse = unknown;
export type PutPushSubscriptionApiArg = {
  body: {
    endpoint: string;
    p256dh: string;
    auth: string;
  };
};
export type DeletePushSubscriptionApiResponse = unknown;
export type DeletePushSubscriptionApiArg = {
  body: {
    endpoint: string;
  };
};
export type SendPushTestApiResponse = /** status 200 Default Response */ {
  sent: number;
  failed: number;
};
export type SendPushTestApiArg = {
  body: {
    endpoint: string;
    p256dh: string;
    auth: string;
  };
};
export type RegisterFirstDeviceApiResponse = /** status 201 Default Response */ {
  deviceId: string;
  accessToken: string;
  expiresIn: number;
};
export type RegisterFirstDeviceApiArg = {
  body: {
    publicKey: string;
    alg: 'hpke-p256-sha256-aes256gcm';
    platform: 'browser' | 'pwa' | 'ios_webview' | 'android_webview';
    label?: string;
    storagePersisted?: boolean;
  };
};
export type UseDeviceApiResponse = /** status 200 Default Response */ {
  deviceId: string;
  accessToken: string;
  expiresIn: number;
};
export type UseDeviceApiArg = {
  id: string;
};
export type ListDevicesApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    generation: number;
    alg: string;
    platform: string;
    label: string | null;
    status: string;
    storagePersisted: boolean | null;
    createdAt: string;
  }[];
  keySetupDoneAt: string | null;
};
export type ListDevicesApiArg = void;
export type AckKeySetupApiResponse = /** status 200 Default Response */ {
  keySetupDoneAt: string;
};
export type AckKeySetupApiArg = void;
export type RecipientKeysApiResponse = /** status 200 Default Response */ {
  ownerUserId: string;
  generation: number | null;
  keys: {
    deviceKeyId: string;
    alg: string;
    publicKey: string;
  }[];
};
export type RecipientKeysApiArg = {
  ownerUserId: string;
};
export type RequestDeviceEnrollmentApiResponse = /** status 201 Default Response */ {
  enrollmentId: string;
  deviceId: string;
  code: string;
  fingerprint: string;
  expiresAt: string;
};
export type RequestDeviceEnrollmentApiArg = {
  body: {
    publicKey: string;
    alg: 'hpke-p256-sha256-aes256gcm';
    platform: 'browser' | 'pwa' | 'ios_webview' | 'android_webview';
    label?: string;
    storagePersisted?: boolean;
  };
};
export type GetDeviceEnrollmentApiResponse = /** status 200 Default Response */ {
  enrollmentId: string;
  status: string;
  rewrapTotal: number | null;
  rewrapDone: number;
};
export type GetDeviceEnrollmentApiArg = {
  id: string;
};
export type VerifyDeviceEnrollmentCodeApiResponse = /** status 200 Default Response */ {
  enrollmentId: string;
  remainingAttempts: number;
  newDevice: {
    id: string;
    alg: string;
    publicKey: string;
    fingerprint: string;
    platform: string;
    label: string | null;
  };
  approverChallenge: {
    dataKeyId: string;
    alg: string;
    enc: string;
    wrappedDek: string;
    envelope: string;
  };
};
export type VerifyDeviceEnrollmentCodeApiArg = {
  body: {
    code: string;
  };
};
export type ConfirmDeviceEnrollmentApiResponse = /** status 200 Default Response */ {
  enrollmentId: string;
  rewrapTotal: number;
};
export type ConfirmDeviceEnrollmentApiArg = {
  id: string;
  body: {
    fingerprint: string;
    approverProof: string;
  };
};
export type GetEnrollmentChallengeApiResponse = /** status 200 Default Response */ {
  enrollmentId: string;
  status: 'code_verified' | 'rewrapping';
  newDevice: {
    id: string;
    alg: string;
    publicKey: string;
    fingerprint: string;
    platform: string;
    label: string | null;
  };
  approverChallenge: {
    dataKeyId: string;
    alg: string;
    enc: string;
    wrappedDek: string;
    envelope: string;
  };
};
export type GetEnrollmentChallengeApiArg = {
  id: string;
};
export type ListEnrollmentRewrapApiResponse = /** status 200 Default Response */ {
  enrollmentId: string;
  newDevice: {
    id: string;
    alg: string;
    publicKey: string;
  };
  items: {
    dataKeyId: string;
    tenantId: string;
    approverWrap: {
      alg: string;
      enc: string;
      wrappedDek: string;
    } | null;
  }[];
  nextAfter: string | null;
};
export type ListEnrollmentRewrapApiArg = {
  after?: string;
  limit?: number;
  id: string;
  'x-approver-proof'?: string;
};
export type SubmitEnrollmentRewrapApiResponse = /** status 200 Default Response */ {
  enrollmentId: string;
  status: string;
  rewrapTotal: number | null;
  rewrapDone: number;
  skipped: number;
};
export type SubmitEnrollmentRewrapApiArg = {
  id: string;
  'x-approver-proof'?: string;
  body: {
    wraps: {
      dataKeyId: string;
      tenantId: string;
      alg: string;
      enc: string;
      wrappedDek: string;
    }[];
  };
};
export type ActivateDeviceEnrollmentApiResponse = /** status 200 Default Response */ {
  deviceId: string;
};
export type ActivateDeviceEnrollmentApiArg = {
  id: string;
  'x-approver-proof'?: string;
};
export type GetRevokeChallengeApiResponse = /** status 200 Default Response */ {
  deviceId: string;
  issuedAt: number;
  expiresAt: string;
  challenge: {
    dataKeyId: string;
    alg: string;
    enc: string;
    wrappedDek: string;
    envelope: string;
  };
};
export type GetRevokeChallengeApiArg = {
  id: string;
};
export type RevokeDeviceApiResponse = /** status 200 Default Response */ {
  deviceId: string;
  status: 'revoked';
};
export type RevokeDeviceApiArg = {
  id: string;
  body: {
    reason?: 'user_revoked' | 'lost' | 'storage_cleared';
    proof?: string;
    issuedAt?: number;
  };
};
export type GetKeyLossStatusApiResponse = /** status 200 Default Response */ {
  status: 'none' | 'active' | 'loss_pending';
  declaredAt: string | null;
  cooldownUntil: string | null;
};
export type GetKeyLossStatusApiArg = void;
export type RequestKeyLossApiResponse = /** status 202 Default Response */ {
  expiresAt: string;
};
export type RequestKeyLossApiArg = void;
export type CancelKeyLossApiResponse = unknown;
export type CancelKeyLossApiArg = void;
export type DeclareKeyLossApiResponse = /** status 200 Default Response */ {
  cooldownUntil: string;
};
export type DeclareKeyLossApiArg = {
  body: {
    token: string;
  };
};
export type CancelKeyLossByLinkApiResponse = unknown;
export type CancelKeyLossByLinkApiArg = {
  body: {
    token: string;
  };
};
export type PutCustomerSensitiveApiResponse = /** status 200 Default Response */ {
  id: string;
  version: number;
  hasRrn: boolean;
};
export type PutCustomerSensitiveApiArg = {
  id: string;
  body: {
    version: number;
    rrn?: string | null;
    dataKey?: {
      id: string;
      generation: number;
      wraps: {
        deviceKeyId: string;
        alg: string;
        enc: string;
        wrappedDek: string;
      }[];
    };
    rrnEnc?: string | null;
  };
};
export type GetCustomerSensitiveApiResponse = /** status 200 Default Response */ {
  rrnEnc: string | null;
  medicalNoteEnc: string | null;
  wraps: {
    dataKeyId: string;
    alg: string;
    enc: string;
    wrappedDek: string;
  }[];
};
export type GetCustomerSensitiveApiArg = {
  id: string;
};
export type ListCustomerAccountsApiResponse = /** status 200 Default Response */ {
  items: {
    version: number;
    id: string;
    bankName: string;
    label: string | null;
    number: string | null;
    holderName: string | null;
    encrypted: boolean;
    createdAt: string;
  }[];
};
export type ListCustomerAccountsApiArg = {
  id: string;
};
export type AddCustomerAccountApiResponse = /** status 201 Default Response */ {
  version: number;
  id: string;
  bankName: string;
  label: string | null;
  number: string | null;
  holderName: string | null;
  encrypted: boolean;
  createdAt: string;
};
export type AddCustomerAccountApiArg = {
  id: string;
  body: {
    bankName: string;
    label?: string | null;
    number: unknown & unknown;
    holderName: string;
  };
};
export type UpdateCustomerAccountApiResponse = /** status 200 Default Response */ {
  version: number;
  id: string;
  bankName: string;
  label: string | null;
  number: string | null;
  holderName: string | null;
  encrypted: boolean;
  createdAt: string;
};
export type UpdateCustomerAccountApiArg = {
  id: string;
  accountId: string;
  body: {
    version: number;
    number: unknown & unknown;
    holderName: string;
  };
};
export type DeleteCustomerAccountApiResponse = unknown;
export type DeleteCustomerAccountApiArg = {
  id: string;
  accountId: string;
};
export type GetCustomerAccountSensitiveApiResponse = /** status 200 Default Response */ {
  accountEnc: string;
  wraps: {
    dataKeyId: string;
    alg: string;
    enc: string;
    wrappedDek: string;
  }[];
};
export type GetCustomerAccountSensitiveApiArg = {
  id: string;
  accountId: string;
};
export type GetCustomerSensitiveViewApiResponse = /** status 200 Default Response */ {
  view: 'masked' | 'full';
  rrn: string | null;
};
export type GetCustomerSensitiveViewApiArg = {
  view?: 'masked' | 'full';
  id: string;
};
export type GetClaimSensitiveViewApiResponse = /** status 200 Default Response */ {
  view: 'masked' | 'full';
  values: {
    [key: string]: unknown;
  } | null;
  valuesSha256: string | null;
};
export type GetClaimSensitiveViewApiArg = {
  view?: 'masked' | 'full';
  id: string;
};
export type GetClaimSensitiveValuesApiResponse = /** status 200 Default Response */ {
  valuesEnc: string | null;
  wraps: {
    dataKeyId: string;
    alg: string;
    enc: string;
    wrappedDek: string;
  }[];
  signatures: {
    id: string;
    commitmentSha256: string | null;
  }[];
};
export type GetClaimSensitiveValuesApiArg = {
  id: string;
};
export type GetFileKeyApiResponse = /** status 200 Default Response */ {
  dataKeyId: string;
  alg: string;
  enc: string;
  wrappedDek: string;
};
export type GetFileKeyApiArg = {
  id: string;
};
export type GetSignatureStrokeApiResponse = /** status 200 Default Response */ {
  strokeEnc: string;
  dataKeyId: string;
  alg: string;
  enc: string;
  wrappedDek: string;
};
export type GetSignatureStrokeApiArg = {
  id: string;
  signatureId: string;
};
export type RegisterClaimDocumentsApiResponse = /** status 201 Default Response */ {
  items: {
    documentId: string;
    fileId: string;
    targetSeq: number;
    uploadPath: string;
  }[];
};
export type RegisterClaimDocumentsApiArg = {
  id: string;
  body: {
    dataKey: {
      id: string;
      generation: number;
      wraps: {
        deviceKeyId: string;
        alg: string;
        enc: string;
        wrappedDek: string;
      }[];
    };
    documents: {
      targetSeq: number;
      kind: 'fax_bundle' | 'claim_form' | 'consent' | 'delegation';
      cipherBytes: number;
      sizeBytes: number;
      sha256Cipher: string;
      pdfSha256: string;
      pageCount: number;
      commitmentVerified?: boolean;
    }[];
    expectedVersion?: number;
  };
};
export type ClaimDocumentReadyApiResponse = /** status 200 Default Response */ {
  status: string;
};
export type ClaimDocumentReadyApiArg = {
  id: string;
  body: {
    expectedVersion?: number;
  } | null;
};
export type RegisterFileApiResponse = /** status 201 Default Response */ {
  fileId: string;
  uploadPath: string;
};
export type RegisterFileApiArg = {
  body: {
    purpose:
      | 'claim_attachment'
      | 'policy_certificate'
      | 'consent_evidence'
      | 'id_card'
      | 'signature_image'
      | 'excel_import'
      | 'thumbnail'
      | 'unclaimed_decisions';
    mime: string;
    sizeBytes: number;
    cipherBytes: number;
    sha256Cipher: string;
    pageCount?: number;
    ownerUserId?: string;
    dataKey?: {
      id: string;
      generation: number;
      wraps: {
        deviceKeyId: string;
        alg: string;
        enc: string;
        wrappedDek: string;
      }[];
    };
    dataKeyId?: string;
  };
};
export type UploadFileContentApiResponse = unknown;
export type UploadFileContentApiArg = {
  id: string;
};
export type DownloadFileContentApiResponse = unknown;
export type DownloadFileContentApiArg = {
  id: string;
};
export type ListAttachmentsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    fileId: string;
    kind: 'document' | 'fax_memo' | 'id_card';
    pageOrder: number;
    imageMode: 'original' | 'scan';
    pageCount: number;
    uploadedBy: string;
    createdAt: string;
  }[];
  totalPages: number;
};
export type ListAttachmentsApiArg = {
  id: string;
};
export type AddAttachmentApiResponse = /** status 201 Default Response */ {
  items: {
    id: string;
    fileId: string;
    kind: 'document' | 'fax_memo' | 'id_card';
    pageOrder: number;
    imageMode: 'original' | 'scan';
    pageCount: number;
    uploadedBy: string;
    createdAt: string;
  }[];
  totalPages: number;
};
export type AddAttachmentApiArg = {
  id: string;
  body: {
    fileId: string;
    kind?: 'document' | 'fax_memo' | 'id_card';
    imageMode?: 'original' | 'scan';
    pageCount?: number;
    replacesAttachmentId?: string;
  };
};
export type ReorderAttachmentsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    fileId: string;
    kind: 'document' | 'fax_memo' | 'id_card';
    pageOrder: number;
    imageMode: 'original' | 'scan';
    pageCount: number;
    uploadedBy: string;
    createdAt: string;
  }[];
  totalPages: number;
};
export type ReorderAttachmentsApiArg = {
  id: string;
  body: {
    ids: string[];
  };
};
export type RemoveAttachmentApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    fileId: string;
    kind: 'document' | 'fax_memo' | 'id_card';
    pageOrder: number;
    imageMode: 'original' | 'scan';
    pageCount: number;
    uploadedBy: string;
    createdAt: string;
  }[];
  totalPages: number;
};
export type RemoveAttachmentApiArg = {
  id: string;
  attachmentId: string;
};
export type ListSignaturesApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    partyRole:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    signerName: string;
    method: string;
    imageFileId: string;
    signedAt: string;
    invalidatedAt: string | null;
  }[];
};
export type ListSignaturesApiArg = {
  id: string;
};
export type AddInPersonSignatureApiResponse = /** status 201 Default Response */ {
  id: string;
  partyRole:
    | 'insured'
    | 'guardian_father'
    | 'guardian_mother'
    | 'contractor'
    | 'beneficiary'
    | 'reward_recipient'
    | 'claimant'
    | 'account_holder'
    | 'vet';
  signerName: string;
  method: string;
  imageFileId: string;
  signedAt: string;
  invalidatedAt: string | null;
};
export type AddInPersonSignatureApiArg = {
  id: string;
  body: {
    partyRole:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    signerName: string;
    imageFileId: string;
    previewSha256: string;
    consentDocumentIds?: string[];
    strokeEnc?: string;
  };
};
export type ListClaimPartiesApiResponse = /** status 200 Default Response */ {
  roles: {
    role:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    label: string;
    required: boolean;
    sameAs: (
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet'
    )[];
  }[];
  items: {
    role:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    sameAsRole:
      | (
          | 'insured'
          | 'guardian_father'
          | 'guardian_mother'
          | 'contractor'
          | 'beneficiary'
          | 'reward_recipient'
          | 'claimant'
          | 'account_holder'
          | 'vet'
        )
      | null;
    customerId: string | null;
    name: string | null;
    phone: string | null;
    relationCode: string | null;
    jobText: string | null;
    workplace: string | null;
    address: string | null;
  }[];
  revision: string;
  editable: boolean;
};
export type ListClaimPartiesApiArg = {
  id: string;
};
export type SetClaimPartiesApiResponse = /** status 200 Default Response */ {
  roles: {
    role:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    label: string;
    required: boolean;
    sameAs: (
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet'
    )[];
  }[];
  items: {
    role:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    sameAsRole:
      | (
          | 'insured'
          | 'guardian_father'
          | 'guardian_mother'
          | 'contractor'
          | 'beneficiary'
          | 'reward_recipient'
          | 'claimant'
          | 'account_holder'
          | 'vet'
        )
      | null;
    customerId: string | null;
    name: string | null;
    phone: string | null;
    relationCode: string | null;
    jobText: string | null;
    workplace: string | null;
    address: string | null;
  }[];
  revision: string;
  editable: boolean;
};
export type SetClaimPartiesApiArg = {
  id: string;
  body: {
    revision: string;
    items: {
      role:
        | 'insured'
        | 'guardian_father'
        | 'guardian_mother'
        | 'contractor'
        | 'beneficiary'
        | 'reward_recipient'
        | 'claimant'
        | 'account_holder'
        | 'vet';
      sameAsRole?:
        | (
            | 'insured'
            | 'guardian_father'
            | 'guardian_mother'
            | 'contractor'
            | 'beneficiary'
            | 'reward_recipient'
            | 'claimant'
            | 'account_holder'
            | 'vet'
          )
        | null;
      customerId?: string | null;
      name?: string | null;
      phone?: string | null;
      relationCode?: string | null;
      jobText?: string | null;
      workplace?: string | null;
      address?: string | null;
    }[];
  };
};
export type PrefillClaimPartiesApiResponse = /** status 200 Default Response */ {
  items: {
    role:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    sameAsRole:
      | (
          | 'insured'
          | 'guardian_father'
          | 'guardian_mother'
          | 'contractor'
          | 'beneficiary'
          | 'reward_recipient'
          | 'claimant'
          | 'account_holder'
          | 'vet'
        )
      | null;
    customerId: string | null;
    name: string | null;
    phone: string | null;
    relationCode: string | null;
    jobText: string | null;
    workplace: string | null;
    address: string | null;
  }[];
  notices: {
    role:
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet';
    code: string;
    message: string;
  }[];
};
export type PrefillClaimPartiesApiArg = {
  id: string;
};
export type ListConsentDocumentsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    consentType: string;
    version: string;
    effectiveAt: string;
    requiresReconsent: boolean;
  }[];
};
export type ListConsentDocumentsApiArg = void;
export type CustomerConsentsApiResponse = /** status 200 Default Response */ {
  ready: boolean;
  statuses: {
    consentType:
      | 'collect_use'
      | 'unique_id'
      | 'sensitive'
      | 'third_party'
      | 'claim_delegation'
      | 'planner_terms'
      | 'privacy_policy'
      | 'processing_entrustment';
    state: 'valid' | 'revoked' | 'expired' | 'refused' | 'invalid' | 'missing';
    outdated: boolean;
    recordId: string | null;
    documentVersion: string | null;
    issues: {
      code: string;
      message: string;
    }[];
  }[];
};
export type CustomerConsentsApiArg = {
  id: string;
};
export type RecordConsentApiResponse = /** status 201 Default Response */ {
  id: string;
};
export type RecordConsentApiArg = {
  id: string;
  body: {
    consentDocumentId: string;
    granted: boolean;
    method: 'in_person_signature' | 'untact_link' | 'paper_upload';
    signatureId?: string;
    evidenceFileId?: string;
    expiresAt?: string;
  };
};
export type RevokeConsentApiResponse = unknown;
export type RevokeConsentApiArg = {
  id: string;
};
export type IssueSigningLinkApiResponse = /** status 201 Default Response */ {
  requestId: string;
  link: string;
  expiresAt: string;
};
export type IssueSigningLinkApiArg = {
  id: string;
  body: {
    roles: (
      | 'insured'
      | 'guardian_father'
      | 'guardian_mother'
      | 'contractor'
      | 'beneficiary'
      | 'reward_recipient'
      | 'claimant'
      | 'account_holder'
      | 'vet'
    )[];
    recipientPhoneLast4?: string;
  };
};
export type ListSigningLinksApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    roles: string[];
    status: string;
    attempts: number;
    maxAttempts: number;
    expiresAt: string;
    openedAt: string | null;
    submittedAt: string | null;
  }[];
};
export type ListSigningLinksApiArg = {
  id: string;
};
export type RevokeSigningLinkApiResponse = unknown;
export type RevokeSigningLinkApiArg = {
  id: string;
};
export type IssueUnclaimedLinkApiResponse = /** status 201 Default Response */ {
  requestId: string;
  link: string;
  expiresAt: string;
};
export type IssueUnclaimedLinkApiArg = {
  id: string;
};
export type ListUnclaimedLinksApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    status: string;
    expiresAt: string;
    openedAt: string | null;
    submittedAt: string | null;
    inputFileId: string | null;
  }[];
};
export type ListUnclaimedLinksApiArg = {
  id: string;
};
export type RevokeUnclaimedLinkApiResponse = unknown;
export type RevokeUnclaimedLinkApiArg = {
  id: string;
};
export type GetUnclaimedDecisionsApiResponse = /** status 200 Default Response */ {
  fileId: string | null;
  version: number;
};
export type GetUnclaimedDecisionsApiArg = {
  id: string;
};
export type PutUnclaimedDecisionsApiResponse = /** status 200 Default Response */ {
  version: number;
};
export type PutUnclaimedDecisionsApiArg = {
  id: string;
  body: {
    fileId: string;
    version: number;
  };
};
export type GetCouponsApiResponse = /** status 200 Default Response */ {
  balance: number;
  reserved: number;
  pool: number | null;
  members:
    | {
        userId: string;
        name: string;
        role: string;
        balance: number;
      }[]
    | null;
  testCharge: boolean;
  devSend: boolean;
};
export type GetCouponsApiArg = void;
export type DistributeCouponsApiResponse = /** status 200 Default Response */ {
  pool: number;
};
export type DistributeCouponsApiArg = {
  body: {
    userId: string;
    quantity: number;
  };
};
export type TestChargeCouponsApiResponse = /** status 200 Default Response */ {
  balance: number;
};
export type TestChargeCouponsApiArg = {
  body: {
    quantity: number;
  };
};
export type GetCouponDevTargetsApiResponse = /** status 200 Default Response */ {
  items: {
    tenantId: string;
    tenantName: string;
    tenantKind: string;
    userId: string;
    userName: string;
    role: string;
    balance: number;
  }[];
};
export type GetCouponDevTargetsApiArg = {
  email: string;
};
export type SendCouponsAsDeveloperApiResponse = /** status 200 Default Response */ {
  balance: number;
};
export type SendCouponsAsDeveloperApiArg = {
  body: {
    tenantId: string;
    userId: string;
    quantity: number;
    memo?: string;
  };
};
export type GetCouponBundlesApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    name: string;
    quantity: number;
    priceKrw: number;
  }[];
  payment: 'test' | 'unavailable';
};
export type GetCouponBundlesApiArg = void;
export type PurchaseCouponsApiResponse = /** status 200 Default Response */ {
  orderId: string;
  balance: number;
};
export type PurchaseCouponsApiArg = {
  body: {
    bundleId: string;
  };
};
export type GetCouponOrdersApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    bundleName: string;
    quantity: number;
    amountKrw: number;
    payment: 'test';
    paidAt: string;
  }[];
};
export type GetCouponOrdersApiArg = void;
export type ListAssistantAssignmentsApiResponse = /** status 200 Default Response */ {
  items: {
    assistantUserId: string;
    plannerUserId: string;
    createdAt: string;
    revokedAt: string | null;
  }[];
};
export type ListAssistantAssignmentsApiArg = void;
export type AssignAssistantApiResponse = /** status 201 Default Response */ {
  assistantUserId: string;
  plannerUserId: string;
};
export type AssignAssistantApiArg = {
  body: {
    assistantUserId: string;
    plannerUserId: string;
  };
};
export type RevokeAssistantAssignmentApiResponse = unknown;
export type RevokeAssistantAssignmentApiArg = {
  body: {
    assistantUserId: string;
    plannerUserId: string;
  };
};
export type ListSupportAccessApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    staffUserId: string;
    approvedBy: string;
    reason: string;
    startsAt: string;
    expiresAt: string;
    revokedAt: string | null;
    active: boolean;
  }[];
};
export type ListSupportAccessApiArg = void;
export type GrantSupportAccessApiResponse = /** status 201 Default Response */ {
  id: string;
  expiresAt: string;
};
export type GrantSupportAccessApiArg = {
  body: {
    staffUserId: string;
    reason: string;
    hours: number;
  };
};
export type RevokeSupportAccessApiResponse = unknown;
export type RevokeSupportAccessApiArg = {
  id: string;
};
export type PreviewJoinCodeApiResponse = /** status 200 Default Response */ {
  tenantName: string;
  teams: {
    id: string;
    name: string;
  }[];
};
export type PreviewJoinCodeApiArg = {
  code: string;
};
export type ListJoinParentCandidatesApiResponse = /** status 200 Default Response */ {
  members: {
    userId: string;
    name: string;
  }[];
};
export type ListJoinParentCandidatesApiArg = {
  teamId?: string;
  code: string;
};
export type ListMyJoinRequestsApiResponse = /** status 200 Default Response */ {
  requests: {
    tenantId: string;
    tenantName: string;
    teamName: string | null;
    requestedAt: string;
  }[];
};
export type ListMyJoinRequestsApiArg = void;
export type RequestJoinApiResponse = /** status 201 Default Response */ {
  tenantId: string;
};
export type RequestJoinApiArg = {
  body: {
    code: string;
    teamId?: string | null;
    parentUserId?: string | null;
  };
};
export type GetOrganizationApiResponse = /** status 200 Default Response */ {
  tenantId: string;
  kind: 'solo' | 'org';
  name: string;
  phone: string | null;
  intro: string | null;
  joinCode: string | null;
  officers: {
    userId: string;
    name: string;
    office: 'owner' | 'admin';
  }[];
};
export type GetOrganizationApiArg = void;
export type UpdateOrganizationApiResponse = /** status 200 Default Response */ {
  tenantId: string;
  kind: 'solo' | 'org';
  name: string;
  phone: string | null;
  intro: string | null;
  joinCode: string | null;
  officers: {
    userId: string;
    name: string;
    office: 'owner' | 'admin';
  }[];
};
export type UpdateOrganizationApiArg = {
  body: {
    name?: string;
    phone?: string;
    intro?: string;
  };
};
export type RotateJoinCodeApiResponse = /** status 200 Default Response */ {
  joinCode: string;
};
export type RotateJoinCodeApiArg = void;
export type GetOrgChartApiResponse = /** status 200 Default Response */ {
  teams: {
    id: string;
    name: string;
    description: string | null;
    leaderUserId: string | null;
  }[];
  members: {
    userId: string;
    name: string;
    role: 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
    teamId: string | null;
    parentUserId: string | null;
  }[];
};
export type GetOrgChartApiArg = void;
export type ListJoinRequestsApiResponse = /** status 200 Default Response */ {
  requests: {
    userId: string;
    name: string;
    email: string;
    teamId: string | null;
    parentUserId: string | null;
    requestedAt: string;
  }[];
};
export type ListJoinRequestsApiArg = void;
export type ApproveJoinRequestsApiResponse = /** status 200 Default Response */ {
  results: {
    userId: string;
    ok: boolean;
    code?: string;
    message?: string;
  }[];
};
export type ApproveJoinRequestsApiArg = {
  body: {
    items: {
      userId: string;
      role: 'admin' | 'planner' | 'assistant';
      teamId: string | null;
      parentUserId?: string | null;
    }[];
  };
};
export type RejectJoinRequestsApiResponse = /** status 200 Default Response */ {
  results: {
    userId: string;
    ok: boolean;
    code?: string;
    message?: string;
  }[];
};
export type RejectJoinRequestsApiArg = {
  body: {
    userIds: string[];
  };
};
export type PlaceMemberApiResponse = unknown;
export type PlaceMemberApiArg = {
  userId: string;
  body: {
    teamId: string | null;
    parentUserId: string | null;
  };
};
export type SetMemberOfficeApiResponse = unknown;
export type SetMemberOfficeApiArg = {
  userId: string;
  body: {
    office: ('owner' | 'admin') | null;
  };
};
export type CreateTeamApiResponse = /** status 201 Default Response */ {
  id: string;
  name: string;
  description: string | null;
  leaderUserId: string | null;
};
export type CreateTeamApiArg = {
  body: {
    name: string;
    description?: string | null;
  };
};
export type UpdateTeamApiResponse = /** status 200 Default Response */ {
  id: string;
  name: string;
  description: string | null;
  leaderUserId: string | null;
};
export type UpdateTeamApiArg = {
  teamId: string;
  body: {
    name?: string;
    description?: string | null;
  };
};
export type DeleteTeamApiResponse = unknown;
export type DeleteTeamApiArg = {
  teamId: string;
};
export type AppointTeamLeaderApiResponse = unknown;
export type AppointTeamLeaderApiArg = {
  teamId: string;
  body: {
    userId: string | null;
  };
};
export type GetOrgStatsApiResponse = /** status 200 Default Response */ {
  metric: string;
  unit: 'count' | 'ratio' | 'krw';
  points: {
    day: string;
    value: number;
    base: number | null;
  }[];
};
export type GetOrgStatsApiArg = {
  metric: string;
  from: string;
  to: string;
  teamId?: string;
};
export type ListInsurersApiResponse = /** status 200 Default Response */ {
  items: {
    id: number;
    code: string;
    name: string;
    shortName: string;
    faxAvailable: boolean;
    supportsGroupInsurance: boolean;
    claimFaxMode: 'fixed' | 'customer_issued' | 'online_only' | 'unknown';
    callCenterPhone: string | null;
  }[];
};
export type ListInsurersApiArg = {
  line: 'non_life' | 'life' | 'pet' | 'liability' | 'dental' | 'mutual' | 'other';
};
export type GetClaimFormLayoutApiResponse = /** status 200 Default Response */ {
  id: string;
  fieldMap: {
    [key: string]: unknown;
  }[];
  basePdfAvailable: boolean;
};
export type GetClaimFormLayoutApiArg = {
  id: string;
};
export type GetClaimFormLayoutPdfApiResponse = /** status 200 Default Response */ unknown;
export type GetClaimFormLayoutPdfApiArg = {
  id: string;
};
export type SearchDiseasesApiResponse = /** status 200 Default Response */ {
  items: {
    code: string;
    name: string;
    aliases?: string;
  }[];
  total: number;
};
export type SearchDiseasesApiArg = {
  q: string;
  page?: number;
};
export type SearchDrugsApiResponse = /** status 200 Default Response */ {
  items: {
    itemSeq: string;
    name: string;
    company: string;
    efficacy: string;
    usage: string;
    warning: string;
    caution: string;
    interaction: string;
    sideEffect: string;
    storage: string;
    rxType?: string;
    form?: string;
    atc?: string;
  }[];
  total: number;
};
export type SearchDrugsApiArg = {
  q: string;
  page?: number;
};
export type SearchHospitalsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    name: string;
    kind: string;
    address: string;
    phone: string;
    homepage: string;
    postNo: string;
    openedOn: string;
    doctors: number | null;
    distance: number | null;
    detail: {
      hours:
        | ({
            open: string;
            close: string;
          } | null)[]
        | null;
      lunch: string;
      lunchSat: string;
      reception: string;
      receptionSat: string;
      closedSun: string;
      closedHoliday: string;
      emergencyDay: boolean;
      emergencyNight: boolean;
      emergencyPhone: string;
      parkingSpaces: number | null;
      parkingFee: ('paid' | 'free') | null;
      parkingNote: string;
      place: string;
    } | null;
    transit: {
      mode: string;
      route: string;
      stop: string;
      direction: string;
      distance: string;
      note: string;
    }[];
    specialties: string[];
    subjects: {
      name: string;
      specialists: number | null;
    }[];
  }[];
  total: number;
};
export type SearchHospitalsApiArg = {
  name?: string;
  sido?:
    | '110000'
    | '210000'
    | '220000'
    | '230000'
    | '240000'
    | '250000'
    | '260000'
    | '310000'
    | '320000'
    | '330000'
    | '340000'
    | '350000'
    | '360000'
    | '370000'
    | '380000'
    | '390000'
    | '410000';
  emdong?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  page?: number;
  kind?: '11' | '21' | '28' | '29' | '31' | '41' | '51' | '61' | '71' | '72' | '73' | '75' | '92' | '93' | '01';
  dept?:
    | '10'
    | '11'
    | '12'
    | '13'
    | '14'
    | '15'
    | '16'
    | '17'
    | '18'
    | '19'
    | '20'
    | '21'
    | '22'
    | '23'
    | '24'
    | '25'
    | '26'
    | '50'
    | '51'
    | '52'
    | '53'
    | '54'
    | '55'
    | '56'
    | '57'
    | '58'
    | '59'
    | '61'
    | '80'
    | '81'
    | '82'
    | '83'
    | '84'
    | '85'
    | '86'
    | '87'
    | '88'
    | '00'
    | '01'
    | '02'
    | '03'
    | '04'
    | '05'
    | '06'
    | '07'
    | '08'
    | '09';
};
export type SearchPharmaciesApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    name: string;
    kind: string;
    address: string;
    phone: string;
    homepage: string;
    postNo: string;
    openedOn: string;
    doctors: number | null;
    distance: number | null;
    detail: {
      hours:
        | ({
            open: string;
            close: string;
          } | null)[]
        | null;
      lunch: string;
      lunchSat: string;
      reception: string;
      receptionSat: string;
      closedSun: string;
      closedHoliday: string;
      emergencyDay: boolean;
      emergencyNight: boolean;
      emergencyPhone: string;
      parkingSpaces: number | null;
      parkingFee: ('paid' | 'free') | null;
      parkingNote: string;
      place: string;
    } | null;
    transit: {
      mode: string;
      route: string;
      stop: string;
      direction: string;
      distance: string;
      note: string;
    }[];
    specialties: string[];
    subjects: {
      name: string;
      specialists: number | null;
    }[];
  }[];
  total: number;
};
export type SearchPharmaciesApiArg = {
  name?: string;
  sido?:
    | '110000'
    | '210000'
    | '220000'
    | '230000'
    | '240000'
    | '250000'
    | '260000'
    | '310000'
    | '320000'
    | '330000'
    | '340000'
    | '350000'
    | '360000'
    | '370000'
    | '380000'
    | '390000'
    | '410000';
  emdong?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  page?: number;
};
export type GetReferenceStatusApiResponse = /** status 200 Default Response */ {
  items: {
    dataset: 'hospital' | 'pharmacy' | 'hospital_dept' | 'hira_detail' | 'disease' | 'drug_product' | 'drug_info';
    source: string;
    importedAt: string;
    rowCount: number;
  }[];
};
export type GetReferenceStatusApiArg = void;
export type ListLegalDocumentsApiResponse = /** status 200 Default Response */ {
  items: {
    id: string;
    consentType: 'planner_terms' | 'privacy_policy' | 'processing_entrustment';
    title: string;
    version: string;
    effectiveAt: string;
    retiredAt: string | null;
    requiresReconsent: boolean;
    body: string;
    bodySha256: string;
  }[];
  versions: {
    id: string;
    consentType: 'planner_terms' | 'privacy_policy' | 'processing_entrustment';
    title: string;
    version: string;
    effectiveAt: string;
    retiredAt: string | null;
    requiresReconsent: boolean;
  }[];
};
export type ListLegalDocumentsApiArg = void;
export type GetLegalDocumentApiResponse = /** status 200 Default Response */ {
  id: string;
  consentType: 'planner_terms' | 'privacy_policy' | 'processing_entrustment';
  title: string;
  version: string;
  effectiveAt: string;
  retiredAt: string | null;
  requiresReconsent: boolean;
  body: string;
  bodySha256: string;
};
export type GetLegalDocumentApiArg = {
  id: string;
};
export type GetMyLegalApiResponse = /** status 200 Default Response */ {
  pending: boolean;
  items: {
    consentType: 'planner_terms' | 'privacy_policy' | 'processing_entrustment';
    title: string;
    current: {
      id: string;
      version: string;
      effectiveAt: string;
    } | null;
    acceptedVersion: string | null;
    acceptedAt: string | null;
    pending: boolean;
  }[];
};
export type GetMyLegalApiArg = void;
export type AcceptLegalDocumentsApiResponse = /** status 200 Default Response */ {
  pending: boolean;
  items: {
    consentType: 'planner_terms' | 'privacy_policy' | 'processing_entrustment';
    title: string;
    current: {
      id: string;
      version: string;
      effectiveAt: string;
    } | null;
    acceptedVersion: string | null;
    acceptedAt: string | null;
    pending: boolean;
  }[];
};
export type AcceptLegalDocumentsApiArg = {
  body: {
    consentDocumentIds: string[];
  };
};
