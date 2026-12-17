export const transactionMethods = ['card', 'sandbox', 'BANK_TRANSFER', 'CASH_ON_DELIVERY', 'sandbox_cod'];
export const transactionPaymentStates = ['unpaid', 'pending', 'processing', 'paid', 'sandbox_confirmed', 'sandbox_collected', 'failed', 'refunded'];
export const confirmedPaymentTime = { $ifNull: ['$payment.paidAt', '$paidAt', '$collection.createdAt', '$bankTransfer.receipt.at', null] };
export const confirmedPaymentFilter = {sandbox:false,paymentMethod:{$in:['card','BANK_TRANSFER','CASH_ON_DELIVERY']},
  totalPence:{$type:'number',$gte:0},$and:[{$or:[{paymentStatus:'paid'},{paymentStatus:'refunded',refundVerified:true}]}]};

export const dashboardPaymentProblem = {
  $and: [{ $or: [
    { paymentStatus: 'failed' }, {paymentStatus:{$in:['pending','processing','unpaid']},'payment.lastAttemptFailedAt':{$type:'date'}},
    { paymentReviewRequired: true }, { codReconciliation: 'collection_exception' },
    { 'courierCollection.difference': { $exists: true, $ne: 0 } },
    { 'bankTransfer.state': { $in: ['mismatch', 'late', 'expired'] } },
    { 'paymentDispute.status': { $in: ['open', 'lost'] } },
  ] }],
};
