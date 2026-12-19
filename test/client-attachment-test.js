'use strict';

var fs = require('fs'),
    http = require('..').http,
    //http = require('http'),
    //WSDL = soap.WSDL,
    assert = require('assert'),
    QName = require('..').QName;

describe('SOAP Http attachment', function() {
    it('attachment null', function(done){
        var httpClient = new http({})
        const option = httpClient.buildRequest('http://localhost:1', {}, {}, {});
        assert.ok(!option.multipart)
        assert.ok(option.body)
        done()
    })

    it('sends the unchanged envelope followed by the binary attachment', function() {
        const httpClient = new http({});
        const envelope = '<Envelope><Body/></Envelope>';
        const body = Buffer.from([0x00, 0xff]);
        const options = httpClient.buildRequest('http://localhost:1', envelope, {}, {
            attachments: [{
                name: 'document.pdf',
                contentId: 'document@example.com',
                mimetype: 'application/pdf',
                body: body
            }]
        });

        assert.ok(options.headers['Content-Type'].startsWith('multipart/related;'));
        assert.ok(!options.body);
        assert.strictEqual(options.multipart.length, 2);
        assert.strictEqual(options.multipart[0].body, envelope);
        const part = options.multipart[1];
        assert.strictEqual(part['Content-Disposition'], 'attachment; filename="document.pdf"');
        assert.strictEqual(part['Content-ID'], '<document@example.com>');
        assert.strictEqual(part['Content-Type'], 'application/pdf');
        assert.strictEqual(part['Content-Transfer-Encoding'], 'binary');
        assert.deepStrictEqual(part.body, body);
    })
})
