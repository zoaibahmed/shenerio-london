// Source questions and responses: TIL 2.pdf pp.2–4. Operational statements
// below explicitly reflect the disconnected preview, not promised services.
export const faqGroups = [
  { id:'about',title:'About SHENERIO',items:[
    {id:'what-is-shenerio',q:'What is SHENERIO?',a:'SHENERIO is a London-founded luxury skincare brand inspired by contemporary beauty and South Korean skincare formulation innovation.'},
    {id:'where-based',q:'Where is SHENERIO based?',a:'Our brand is founded in London, United Kingdom.'},
    {id:'where-made',q:'Where are SHENERIO products formulated and manufactured?',a:'Our products are formulated and manufactured in South Korea.'},
    {id:'what-is-lumiclear',q:'What is the LUMICLEAR collection?',a:'LUMICLEAR is our first skincare collection, bringing together two complementary formulations featuring carefully selected cosmetic ingredients.'},
  ]},
  {id:'products',title:'Products and skin',items:[
    {id:'available',q:'What products are currently available?',a:'The inaugural SHENERIO collection features two products: LUMICLEAR TARGET SERUM and LUMICLEAR RADIANCE CREAM.'},
    {id:'skin-types',q:'Are SHENERIO products suitable for all skin types?',a:'Individual skin responses may vary. We recommend reviewing the full ingredient list and performing a patch test before first use. Final product suitability is awaiting manufacturer confirmation.',review:'The LUMICLEAR collection is developed with all skin types in mind.'},
    {id:'gender',q:'Are SHENERIO products suitable for women and men?',a:'Yes. SHENERIO is a skincare brand for women and men. Our products are designed to complement everyday skincare routines regardless of gender.'},
    {id:'sensitive',q:'Can I use the products on sensitive skin?',a:'Individual skin responses vary. Review the full ingredient list and perform a patch test before first use. If you have a known skin sensitivity, seek appropriate professional advice.'},
    {id:'serum-price',q:'What is the price of LUMICLEAR TARGET SERUM?',a:'The confirmed UK price for LUMICLEAR TARGET SERUM is £24.90. The product page shows current pricing for your selected market.'},
    {id:'cream-price',q:'What is the price of LUMICLEAR RADIANCE CREAM?',a:'The confirmed UK price for LUMICLEAR RADIANCE CREAM is £29.90. The product page shows current pricing for your selected market.'},
    {id:'vegan',q:'Are SHENERIO products vegan?',a:'Please contact our team for verified product-specific information.'},
    {id:'cruelty-free',q:'Are SHENERIO products cruelty-free?',a:'Please contact our team for our confirmed animal-testing policy.'},
  ]},
  {id:'usage',title:'How to use',items:[
    {id:'makeup',q:'Can I wear SHENERIO products under makeup?',a:'Apply the serum first, follow with the moisturiser and allow your skincare to settle before applying makeup. Product-specific makeup compatibility is awaiting final approval.',review:'Both LUMICLEAR TARGET SERUM and LUMICLEAR RADIANCE CREAM are designed to complement your makeup routine.'},
    {id:'pairing',q:'Can I use the serum and cream together?',a:'Yes. They are designed to complement one another as part of a skincare routine. Apply LUMICLEAR TARGET SERUM first, followed by LUMICLEAR RADIANCE CREAM.'},
    {id:'frequency',q:'How often should I use the products?',a:'Follow the directions on the product packaging. The intended routine is morning and evening, where suitable.'},
  ]},
  {id:'orders',title:'Orders and delivery',items:[{id:'ordering',q:'How do I place an order?',a:'The shopping bag currently provides a local preview only. Payments, stock and order processing are not connected, so an order cannot be placed in this preview.',review:'Select your preferred product, add it to your shopping bag and follow the secure checkout process. This source wording must remain inactive until a real merchant checkout is connected.'}]},
  {id:'assistance',title:'Customer Care',items:[{id:'contacting',q:'How can I contact SHENERIO?',a:'Visit our Contact page for the enquiry form and current customer-service connection status.'}]},
]
export const careInformation: Record<string,{title:string;copy:string[];pending:boolean}> = {
  shipping:{title:'Shipping & Delivery',pending:true,copy:['Delivery destinations, rates, dispatch location and delivery estimates await confirmed merchant terms. The proposed free UK delivery threshold is not active in this preview. No delivery charge or arrival date is promised.']},
  returns:{title:'Returns & Refunds',pending:true,copy:['The reviewed returns and refunds policy has not yet been supplied. Return eligibility, time limits and the return process require merchant approval before purchasing is enabled. No 30-day return promise is active.']},
  privacy:{title:'Privacy Policy',pending:true,copy:['A reviewed privacy policy is awaiting approval. This page is an availability notice, not a completed legal document.','The Contact form, newsletter and Customer Care currently show their connection status before submission. No enquiry is transmitted through these forms without a configured service. Do not include sensitive personal information.']},
  terms:{title:'Terms & Conditions',pending:true,copy:['Reviewed website and sale terms are awaiting approval. Shopping and account features remain in preview, with no live payment or order processing.']},
  cookies:{title:'Cookie Policy',pending:true,copy:['A reviewed cookie policy and tracking inventory are awaiting approval. No new analytics or advertising tracking has been introduced in this work. Consent controls must be configured alongside any future consent-controlled tracking.']},
  tracking:{title:'Order Tracking',pending:true,copy:['Order tracking is not connected. This preview does not create orders or provide delivery-status updates. A merchant order service is required before tracking is available.']},
}
