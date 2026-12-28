import {absolute} from '../server'
export const dynamic="force-dynamic"
export default function robots(){return {rules:{userAgent:'*',allow:'/'},sitemap:absolute('/sitemap.xml')}}
