const fs = require('fs');
const path = require('path');

const templatePath = path.join(__dirname, 'templates');

module.exports = {
  templateHtmlPdf: ({ title, tbody }) => {
    const fileTemplate = 'default.html';
    const html = fs.readFileSync(path.join(templatePath, fileTemplate), 'utf8');
    return html.replace(/{{title}}/g, title).replace(/{{tbody}}/g, tbody());
  },
};
