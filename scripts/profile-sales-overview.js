const mongoose = require('mongoose');
const config = require(`${process.cwd()}/src/config/config`);
const main=async()=>{
 await mongoose.connect(config.mongoose.url,{autoIndex:false});
 try{
 const db=mongoose.connection.db;
 const [largest]=await db.collection('sales').aggregate([{$group:{_id:'$site',n:{$sum:1}}},{$sort:{n:-1}},{$limit:1}]).toArray();
 const site=largest._id;
 const docs=await db.collection('sales').find({site,status:{$ne:'DRAFT'}},{projection:{journalTransaction:1,'items.journalTransaction':1}}).toArray();
 const refs=docs.flatMap(d=>[d.journalTransaction,...(d.items||[]).map(i=>i.journalTransaction)]).filter(Boolean);
 const rows=await db.collection('journaltransactions').aggregate([
 {$match:{site,$or:[{_id:{$in:refs}},{sourceType:{$in:['SALE','SALE_ADJUSTMENT']},sourceId:{$in:docs.map(d=>d._id)}}]}},
 {$group:{_id:{source:{$in:[{$ifNull:['$sourceType','']},['SALE','SALE_ADJUSTMENT']]},reversed:{$ne:[{$ifNull:['$reversedBy',null]},null]},reversal:{$ne:[{$ifNull:['$reverses',null]},null]},dateType:{$type:'$transactionDate'}},count:{$sum:1}}}]).toArray();
 const build=await db.command({buildInfo:1});
 process.stdout.write('[sales-journal-shape] '+JSON.stringify({version:build.version,rows})+'\n');
 }finally{await mongoose.disconnect();}
};main().catch(()=>{process.stderr.write('Shape diagnostic failed\n');process.exitCode=1;});
