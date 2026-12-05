const fs=require('node:fs'),path=require('node:path');
const from=path.join(__dirname,'node_modules','three');
const to=path.resolve(__dirname,process.argv[2]||'src/vendor');
fs.mkdirSync(to,{recursive:true});
fs.copyFileSync(path.join(from,'build','three.module.js'),path.join(to,'three.module.js'));
fs.cpSync(path.join(from,'examples','jsm'),path.join(to,'addons'),{recursive:true,force:true});

fs.copyFileSync(path.join(from,'LICENSE'),path.join(to,'THREE-LICENSE.txt'));
