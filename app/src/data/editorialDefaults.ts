import chapters from './brandChapters.json';
import {formulationIngredients} from './formulation';
import type {EditorialContent} from '@/lib/editorialContent';
import {homepageCampaign,footerContent} from './editable-storefront';
export const editorialDefaults: Record<string,EditorialContent>={
 ...chapters,
 'homepage-campaign':homepageCampaign,
 footer:footerContent,
 'formulation-note': {
   key: 'formulation-note',
   title: 'A Note on Our Formulations',
   subtitle: 'Two creations. One considered approach.',
   intro: 'We choose each ingredient for the role it plays in a formulation. The LUMICLEAR ritual begins with a lightweight serum and follows with a moisturising cream.',
   sections: [{
     heading: 'Treat, then nourish.',
     subheading: '',
     paragraphs: ['Apply LUMICLEAR Target Serum first, then follow with LUMICLEAR Radiance Cream.'],
   }],
   images: [
     { slot: 'primary', src: '/assets/home-serum-lifestyle-960.webp', alt: 'LUMICLEAR Target Serum in pink glass beside ripples of liquid.', caption: 'Treat · LUMICLEAR Target Serum' },
     { slot: 'secondary', src: '/assets/home-cream-lifestyle-960.webp', alt: 'LUMICLEAR Radiance Cream in its pink glass jar.', caption: 'Nourish · LUMICLEAR Radiance Cream' },
   ],
 },
 'newsletter-home':{key:'newsletter-home',title:'A closer connection.',subtitle:'Letters from the House',intro:'New collections, skincare perspectives and considered updates. An invitation to stay part of our journey.',sections:[],images:[{slot:'primary',src:'/assets/home-cream-lifestyle-960.webp',alt:'LUMICLEAR Radiance Cream on pale stone with a blush satin ribbon.',caption:'LUMICLEAR Radiance Cream.'}]},
 'newsletter-popup':{key:'newsletter-popup',title:'Enter the world of SHENERIO.',subtitle:'Letters from the House',intro:'Discover thoughtful skincare, new creations and stories from our House.',sections:[],images:[{slot:'primary',src:'/assets/home-serum-lifestyle-960.webp',alt:'LUMICLEAR Target Serum in pink glass beside ripples of clear liquid.',caption:''}]},
 'ingredient-atlas':{key:'ingredient-atlas',title:'Ingredients, in perspective.',subtitle:'The ingredient collection',intro:'Illustrative ingredient and cosmetic photography, selected to explain formulation roles.',sections:[],images:formulationIngredients.map(item=>({slot:item.id,src:item.image,alt:item.alt,caption:item.role}))},
};
