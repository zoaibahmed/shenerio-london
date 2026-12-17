import type { EditorialContent } from '@/lib/editorialContent';

export const homepageCampaign: EditorialContent = {
  key:'homepage-campaign', title:'Homepage campaign', subtitle:'', intro:'',
  sections:[
    { subheading:'ADVANCED SKINCARE. REFINED BY DESIGN.', heading:'The Art of Elevated Skincare',
      paragraphs:['Born in London. Formulated and manufactured in South Korea. A considered approach to skincare, where thoughtful ingredients and everyday rituals come together.'] },
    { subheading:'THE LUMICLEAR COLLECTION', heading:'Texture, Perfected',
      paragraphs:['Weightless creams and concentrated serums — sensory formulations that absorb beautifully and layer effortlessly under makeup.'] },
    { subheading:'A LONDON VISION. SOUTH KOREAN FORMULATION.', heading:'Where Two Worlds Meet',
      paragraphs:['London refinement, Korean formulation innovation. Thoughtful ingredients. Considered formulations. An elevated approach to everyday skincare.'] },
  ],
  images:[
    {slot:'silk',src:'/assets/hero-still-1.jpg',alt:'Blush pink silk draped in soft folds',caption:''},
    {slot:'texture',src:'/assets/hero-still-2.jpg',alt:'Swirl of pale pink cream texture',caption:''},
  ],
};
export const footerContent: EditorialContent = {
  key:'footer', title:'Footer and social links', subtitle:'',
  intro:'Advanced skincare. Refined by design. Founded in London, United Kingdom — formulated and manufactured in South Korea.',
  sections:[
    {heading:'Contact Us',subheading:'/contact',paragraphs:[]},
    {heading:'FAQ',subheading:'/faq',paragraphs:[]},
    {heading:'Shipping & Delivery',subheading:'/faq#shipping',paragraphs:[]},
    {heading:'Returns & Refunds',subheading:'/faq#returns',paragraphs:[]},
    {heading:'',subheading:'',paragraphs:[]},
    {heading:'',subheading:'',paragraphs:[]},
  ],
  images:[],
};
