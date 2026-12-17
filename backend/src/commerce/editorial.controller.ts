import {Controller,Get,Put,Post,Param,Body,Req,UseGuards,BadRequestException,ForbiddenException,ConflictException,NotFoundException} from '@nestjs/common';
import {InjectConnection} from '@nestjs/mongoose';
import {Connection} from 'mongoose';
import {JwtAuthGuard} from '../auth/jwt-auth.guard';
const keys=['our-story','our-future','founders-letter','formulation-note','newsletter-home','newsletter-popup','ingredient-atlas','homepage-campaign','footer'];
function checkKey(key:string){if(!keys.includes(key))throw new NotFoundException('Unknown editorial chapter');}
function content(value:any,key:string){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['key','title','subtitle','intro','sections','images'].includes(k)))throw new BadRequestException('Use the editorial content fields.');
 const text=(v:unknown,max=10000)=>{if(typeof v!=='string'||v.length>max)throw new BadRequestException('Review the text length.');return v.trim();};
 if(JSON.stringify(value).length>120000)throw new BadRequestException('This chapter is too large.');
 const title=text(value.title,200);if(!title)throw new BadRequestException('Enter a chapter title.');
 if(!Array.isArray(value.sections)||value.sections.length>30||!Array.isArray(value.images)||value.images.length>20)throw new BadRequestException('Review the chapter sections and photographs.');
 const sections=value.sections.map((s:any)=>{if(!s||Object.keys(s).some(k=>!['heading','subheading','paragraphs'].includes(k))||!Array.isArray(s.paragraphs)||s.paragraphs.length>100)throw new BadRequestException('Review this chapter section.');return {heading:text(s.heading,300),subheading:text(s.subheading,500),paragraphs:s.paragraphs.map((p:unknown)=>text(p)).filter(Boolean)};});
 if(key==='homepage-campaign'&&(sections.length!==3||sections.some((slide:any)=>!slide.heading||slide.heading.length>88||!slide.subheading||slide.subheading.length>80||!slide.paragraphs.length||slide.paragraphs.join(' ').length>220)))
  throw new BadRequestException('Keep all three campaigns. Each needs a short title, supporting line and description.');
 if(key==='footer'&&(sections.length!==6||sections.some(({heading,subheading}:any,index:number)=>
  index<4||heading||subheading ? !heading||heading.length>56||!validFooterUrl(subheading,index>=4) : false)))
  throw new BadRequestException('Enter a name and valid website address for each footer link. Social links require HTTPS.');
 const slots=new Set<string>();const images=value.images.map((image:any)=>{if(!image||Object.keys(image).some(k=>!['slot','src','alt','caption'].includes(k)))throw new BadRequestException('Review the image fields.');const slot=text(image.slot,80),src=text(image.src,2000),alt=text(image.alt,500);if(!/^[a-z0-9-]+$/.test(slot)||slots.has(slot)||(!src||!(/^(https:\/\/|\/(?!\/))/.test(src)||process.env.NODE_ENV!=='production'&&src.startsWith((process.env.API_PUBLIC_URL||'http://localhost:4000')+'/api/v1/uploads/')))||src&&!alt)throw new BadRequestException('Use unique image slots, a local/HTTPS image and descriptive alternative text.');slots.add(slot);return {slot,src,alt,caption:text(image.caption,500)};});
 return {key,title,subtitle:text(value.subtitle,500),intro:text(value.intro,2000),sections,images};
}
function validFooterUrl(value:string,external:boolean) {
 if(!external&&/^\/(?![/\\])[^\\\s]*$/.test(value))return true;
 try {const url=new URL(value);return url.protocol==='https:'&&Boolean(url.hostname)&&!url.username&&!url.password;}catch{return false;}
}
@Controller('editorial')
export class PublicEditorialController{
 constructor(@InjectConnection() private db:Connection){}
 @Get(':key') async read(@Param('key') key:string){checkKey(key);const row=await this.db.collection('editorial_content').findOne({key},{projection:{published:1,unpublished:1}});return {content:row?.published||null,disabled:row?.unpublished===true};}
}
@UseGuards(JwtAuthGuard)
@Controller('admin/editorial')
export class EditorialController{
 constructor(@InjectConnection() private db:Connection){}
 private permit(req:any){if(!['ADMIN','SUPER_ADMIN','STORE_MANAGER','CONTENT_MANAGER'].includes(req.user.role))throw new ForbiddenException();}
 @Get() async list(@Req() req:any){this.permit(req);return {items:await this.db.collection('editorial_content').find({},{projection:{key:1,revision:1,updatedAt:1,unpublished:1,'draft.title':1,'published.title':1}}).toArray()};}
 @Get(':key') async read(@Req() req:any,@Param('key') key:string){this.permit(req);checkKey(key);return await this.db.collection('editorial_content').findOne({key})||{key,revision:0,draft:null,published:null,history:[]};}
 private async write(req:any,key:string,expectedRevision:number,change:Record<string,unknown>,action:string){
  this.permit(req);checkKey(key);if(!Number.isInteger(expectedRevision)||expectedRevision<0)throw new BadRequestException('Reload the chapter before saving.');
  const collection=this.db.collection('editorial_content');await collection.createIndex({key:1},{unique:true});const previous=await collection.findOne({key});if((previous?.revision||0)!==expectedRevision)throw new ConflictException('This chapter changed. Reload it before saving.');
  const now=new Date(),snapshot=previous?{revision:previous.revision,at:now,actor:req.user.sub,draft:previous.draft,published:previous.published,unpublished:previous.unpublished===true}:null;
  let row;
  if(!previous){try{await collection.insertOne({key,revision:1,createdAt:now,updatedAt:now,updatedBy:req.user.sub,history:[],...change});}catch(error:any){if(error.code===11000)throw new ConflictException('This chapter was created elsewhere. Reload it.');throw error;}row=await collection.findOne({key});}
  else{row=await collection.findOneAndUpdate({key,revision:expectedRevision},{$set:{...change,updatedAt:now,updatedBy:req.user.sub},$inc:{revision:1},$push:{history:{$each:[snapshot],$slice:-20}}} as any,{returnDocument:'after',includeResultMetadata:false});if(row&&Object.prototype.hasOwnProperty.call(row,'value'))row=row.value;if(!row)throw new ConflictException('This chapter changed. Reload it before saving.');}
  await this.db.collection('audit_logs').insertOne({kind:'editorial',action,recordId:key,actor:req.user.sub,createdAt:now});return row;
 }
 @Put(':key') save(@Req() req:any,@Param('key') key:string,@Body() body:any){this.permit(req);checkKey(key);return this.write(req,key,body.revision,{draft:content(body.content,key)},'editorial_draft_saved');}
 @Post(':key/publish') async publish(@Req() req:any,@Param('key') key:string,@Body() body:any){this.permit(req);checkKey(key);if(typeof body.approvalReference!=='string'||body.approvalReference.trim().length<3||body.approvalReference.length>500)throw new BadRequestException('Add the approval reference.');if(body.reviewed!==true)throw new BadRequestException('Confirm that copy, image rights and claims have been reviewed.');const row=await this.db.collection('editorial_content').findOne({key});if(!row?.draft)throw new BadRequestException('Save a draft before publishing.');if(key==='formulation-note'&&/doctor|physician|dermatolog/i.test(row.draft.title))throw new BadRequestException('Medical attribution requires a separately verified professional approval. Use the formulation-note title for now.');return this.write(req,key,body.revision,{published:content(row.draft,key),unpublished:false,publishedApproval:{reference:body.approvalReference.trim(),reviewer:req.user.sub,at:new Date()}},'editorial_published');}
 @Post(':key/unpublish') unpublish(@Req() req:any,@Param('key') key:string,@Body() body:any){return this.write(req,key,body.revision,{published:null,unpublished:true},'editorial_unpublished');}
 @Post(':key/restore/:revision') async restore(@Req() req:any,@Param('key') key:string,@Param('revision') revision:string,@Body() body:any){this.permit(req);checkKey(key);const row=await this.db.collection('editorial_content').findOne({key}),snapshot=row?.history?.find((item:any)=>item.revision===Number(revision));if(!snapshot?.draft)throw new NotFoundException('This revision is unavailable.');return this.write(req,key,body.revision,{draft:content(snapshot.draft,key)},'editorial_draft_restored');}
}
