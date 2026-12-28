import {absolute,catalog} from '../server'
export const dynamic="force-dynamic"
export default async function sitemap(){
 const {products,collections}=await catalog()
 return ['/','/collections/all',...collections.map(c=>'/collections/'+encodeURIComponent(c.handle)),...products.map(p=>'/products/'+encodeURIComponent(p.handle))].map(path=>({url:absolute(path)}))
}
