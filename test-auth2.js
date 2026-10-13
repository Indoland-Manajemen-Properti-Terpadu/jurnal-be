const mongoose = require('mongoose');

const id = new mongoose.Types.ObjectId();
console.log('ObjectId.id:', id.id);
console.log('ObjectId._id:', id._id);
