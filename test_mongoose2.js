const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({ name: String });
const User = mongoose.model('User', userSchema);

const logSchema = new mongoose.Schema({
  action: String,
  performedBy: {
    type: mongoose.Schema.Types.Mixed,
    ref: function(doc) {
      if (mongoose.isObjectIdOrHexString(this.performedBy)) {
        return 'User';
      }
      return null;
    }
  }
});
const Log = mongoose.model('Log', logSchema);

async function run() {
  await mongoose.connect('mongodb://127.0.0.1:27017/jurnal-be-dev', { useNewUrlParser: true, useUnifiedTopology: true });
  await User.deleteMany({});
  await Log.deleteMany({});
  
  const u = await User.create({ name: 'Admin' });
  await Log.create({ action: 'CREATE', performedBy: 'API' });
  await Log.create({ action: 'UPDATE', performedBy: u._id });
  
  try {
    const logs = await Log.find().populate('performedBy');
    console.log(JSON.stringify(logs, null, 2));
  } catch (err) {
    console.error('Error populating:', err);
  }
  
  await mongoose.disconnect();
}
run();
