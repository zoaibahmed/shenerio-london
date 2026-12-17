import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

async function load(name) {
  const source=await readFile(new URL(`../src/data/${name}.ts`,import.meta.url),'utf8')
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}
const { activeAnnouncements, announcements }=await load('announcements')
const { productIdsForIngredient, sourceFormulas }=await load('formulaSource')
const { filmIsPublishable, textureFilm }=await load('homepage')
const { collectionCopy }=await load('collection')
const { products }=await load('products')
const { formulationCopy, formulationIngredients }=await load('formulation')

test('all four client announcement categories exist in private preview',()=>{
  assert.equal(activeAnnouncements(true).length,4)
  assert.equal(announcements[0].text,'Check delivery availability')
  assert.equal(new Set(announcements.map(item=>item.category)).size,4)
  assert.ok(announcements.every(item=>item.to.startsWith('/')))
})
test('public announcements use four reviewed categories without unconfirmed offer or launch dates',()=>{
  const active=activeAnnouncements(false)
  assert.equal(active.length,4)
  assert.ok(active.every(item=>item.approved))
  assert.doesNotMatch(JSON.stringify(active),/arriving soon|this month|exclusive seasonal/i)
})
test('the client PDF maps hydration and conditioning ingredients to both products',()=>{
  for(const ingredient of ['Niacinamide','Glycerin','Panthenol','Sodium Hyaluronate','Allantoin'])assert.deepEqual(productIdsForIngredient(ingredient),['serum','cream'])
})
test('emollients and exact source botanicals are specific to the cream',()=>{
  for(const ingredient of ['Squalane','Butyrospermum Parkii Butter','Aloe Barbadensis Flower Extract','Saccharomyces Ferment Filtrate','Centella Asiatica Extract'])assert.deepEqual(productIdsForIngredient(ingredient),['cream'])
  assert.deepEqual(productIdsForIngredient('Aloe Barbadensis Leaf Extract'),[])
  assert.deepEqual(productIdsForIngredient('Bifida Ferment Filtrate'),[])
  assert.ok(!JSON.stringify(sourceFormulas).includes('%'))
})
test('autoplay publication requires a rights record, media and poster as well as approval',()=>{
  assert.equal(filmIsPublishable(textureFilm),false)
  assert.equal(filmIsPublishable({...textureFilm,approved:true,rightsRecord:''}),false)
  assert.equal(filmIsPublishable({...textureFilm,approved:true,rightsRecord:'QA rights fixture'}),true)
  assert.equal(filmIsPublishable({...textureFilm,approved:true,rightsRecord:'QA rights fixture',src:''}),false)
  assert.equal(filmIsPublishable({...textureFilm,approved:true,rightsRecord:'QA rights fixture',poster:''}),false)
})
test('the collection preserves both client introductions and closing statements with only two real products',()=>{
  assert.equal(collectionCopy.heading,'THE COLLECTIONS.')
  assert.equal(collectionCopy.title,'DISCOVER THE WORLD OF SHENERIO.')
  assert.equal(collectionCopy.introduction.length,2)
  assert.equal(collectionCopy.closing.length,2)
  assert.deepEqual(collectionCopy.products.map(item=>item.id),['serum','cream'])
  assert.deepEqual(products.map(item=>item.price),[24.9,29.9])
  assert.ok(collectionCopy.products.every(item=>item.description && item.reviewCopy.length===2))
})
test('Formulation retains the full client introduction and every required education chapter',()=>{
  assert.equal(formulationCopy.heading,'THE FORMULATION.')
  assert.equal(formulationCopy.title,'UNDERSTANDING THE INGREDIENTS BEHIND YOUR SKINCARE.')
  assert.equal(formulationCopy.introduction.length,3)
  assert.deepEqual(formulationCopy.chapters.map(item=>item.id),['hydration','conditioning','nourishment','niacinamide','botanicals','commitment'])
  assert.equal(formulationCopy.chapters.reduce((sum,item)=>sum+item.paragraphs.length,0),12)
  assert.ok(!JSON.stringify(formulationCopy).includes('%'))
})
test('all eight atlas selections have source-listed associations and distinct imagery',()=>{
  assert.equal(formulationIngredients.length,8)
  assert.equal(new Set(formulationIngredients.map(item=>item.image)).size,8)
  for(const item of formulationIngredients)assert.ok(productIdsForIngredient(item.inci).length>0,item.name)
  assert.deepEqual(productIdsForIngredient(formulationIngredients.find(item=>item.id==='shea-butter').inci),['cream'])
})
