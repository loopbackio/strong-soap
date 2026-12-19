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

    it('attachment length 1', function(done){
        var httpClient = new http({})
        const optionEx = {
            attachments:[{ 
                name: 'teste',
                contentId: '123445555',
                mimetype: 'jpeg',
                body: 'stream file'
            }]
        }
        const option = httpClient.buildRequest('http://localhost:1', {}, {}, optionEx);
        assert.ok(option.multipart.length > 0)
        assert.ok(!option.body)
        done()
    })
})
describe('SOAP Http attachment headers', function() {
    var attachment = {
        name: 'document.pdf',
        contentId: 'document@example.com',
        mimetype: 'application/pdf',
        body: 'stream file'
    };

    function build(headers, attachments) {
        var httpClient = new http({});
        return httpClient.buildRequest('http://localhost:1', '<xml/>', headers,
            {attachments: attachments || [attachment]});
    }

    function param(header, name) {
        var match = new RegExp(';\\s*' + name + '="((?:[^"\\\\]|\\\\.)*)"')
            .exec(header);
        return match && match[1];
    }

    it('labels a SOAP 1.1 envelope as text/xml', function() {
        var option = build({'Content-Type': 'text/xml; charset=utf-8'});
        assert.equal(param(option.headers['Content-Type'], 'start-info'), 'text/xml');
        assert.equal(param(option.multipart[0]['Content-Type'], 'type'), 'text/xml');
    });

    it('labels a SOAP 1.2 envelope as application/soap+xml', function() {
        var option = build({'Content-Type': 'application/soap+xml; charset=utf-8'});
        var contentType = option.headers['Content-Type'];
        assert.ok(/^multipart\/related;/.test(contentType), contentType);
        assert.equal(param(contentType, 'type'), 'application/xop+xml');
        assert.equal(param(contentType, 'start-info'), 'application/soap+xml');
        assert.equal(option.multipart[0]['Content-Type'],
            'application/xop+xml; charset=UTF-8; type="application/soap+xml"');
    });

    it('keeps the SOAP 1.2 action parameter', function() {
        var option = build({
            'content-type': 'application/soap+xml; charset=utf-8; action="urn:t/Upload"'
        });
        assert.equal(param(option.headers['Content-Type'], 'start-info'),
            'application/soap+xml; action=\\"urn:t/Upload\\"');
        assert.equal(option.multipart[0]['Content-Type'],
            'application/xop+xml; charset=UTF-8; ' +
            'type="application/soap+xml; action=\\"urn:t/Upload\\""');
    });

    it('passes other Content-Type parameters through as is', function() {
        var option = build({'Content-Type': 'Application/SOAP+XML;Charset=utf-8;action=Upload'});
        assert.equal(param(option.headers['Content-Type'], 'start-info'),
            'Application/SOAP+XML;action=Upload');
    });

    it('falls back to text/xml when there is no Content-Type', function() {
        var option = build({});
        assert.equal(param(option.headers['Content-Type'], 'start-info'), 'text/xml');
        assert.equal(param(option.multipart[0]['Content-Type'], 'type'), 'text/xml');
    });
});

describe('SOAP client attachment request', function() {
    var soap = require('..').soap;
    var os = require('os');
    var path = require('path');

    function wsdlFor(version) {
        var soapNs = version === '1.2' ?
            'http://schemas.xmlsoap.org/wsdl/soap12/' :
            'http://schemas.xmlsoap.org/wsdl/soap/';
        var file = path.join(os.tmpdir(), 'strong-soap-mtom-' +
            version.replace('.', '') + '-' + process.pid + '.wsdl');
        fs.writeFileSync(file,
            '<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"' +
            ' xmlns:soap="' + soapNs + '"' +
            ' xmlns:xs="http://www.w3.org/2001/XMLSchema"' +
            ' xmlns:tns="urn:t" targetNamespace="urn:t">' +
            '<wsdl:types><xs:schema targetNamespace="urn:t" elementFormDefault="qualified">' +
            '<xs:element name="Upload"><xs:complexType><xs:sequence>' +
            '<xs:element name="data" type="xs:base64Binary"/>' +
            '</xs:sequence></xs:complexType></xs:element></xs:schema></wsdl:types>' +
            '<wsdl:message name="In"><wsdl:part name="p" element="tns:Upload"/></wsdl:message>' +
            '<wsdl:portType name="PT"><wsdl:operation name="Upload">' +
            '<wsdl:input message="tns:In"/><wsdl:output message="tns:In"/>' +
            '</wsdl:operation></wsdl:portType>' +
            '<wsdl:binding name="B" type="tns:PT">' +
            '<soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>' +
            '<wsdl:operation name="Upload"><soap:operation soapAction="urn:t/Upload"/>' +
            '<wsdl:input><soap:body use="literal"/></wsdl:input>' +
            '<wsdl:output><soap:body use="literal"/></wsdl:output>' +
            '</wsdl:operation></wsdl:binding>' +
            '<wsdl:service name="S"><wsdl:port name="P" binding="tns:B">' +
            '<soap:address location="http://localhost:1/"/></wsdl:port></wsdl:service>' +
            '</wsdl:definitions>');
        return file;
    }

    function send(version, extraHeaders, done) {
        var sent;
        var request = function(options, cb) {
            sent = options;
            cb(null, {statusCode: 200, headers: {}}, '');
            return {headers: {}};
        };
        soap.createClient(wsdlFor(version), {request: request}, function(err, client) {
            if (err) return done(err);
            client.Upload({data: 'AA=='}, function() {
                done(null, sent);
            }, {attachments: [{
                name: 'document.pdf',
                contentId: 'document@example.com',
                mimetype: 'application/pdf',
                body: Buffer.from('%PDF')
            }]}, extraHeaders);
        });
    }

    it('sends a SOAP 1.1 envelope as text/xml', function(done) {
        send('1.1', undefined, function(err, sent) {
            if (err) return done(err);
            assert.ok(/start-info="text\/xml"/.test(sent.headers['Content-Type']));
            assert.equal(sent.multipart[0]['Content-Type'],
                'application/xop+xml; charset=UTF-8; type="text/xml"');
            assert.equal(sent.headers.SOAPAction, '"urn:t/Upload"');
            done();
        });
    });

    it('sends a SOAP 1.2 envelope as application/soap+xml', function(done) {
        send('1.2', undefined, function(err, sent) {
            if (err) return done(err);
            assert.ok(/start-info="application\/soap\+xml"/
                .test(sent.headers['Content-Type']), sent.headers['Content-Type']);
            assert.equal(sent.multipart[0]['Content-Type'],
                'application/xop+xml; charset=UTF-8; type="application/soap+xml"');
            assert.ok(/soap-envelope/.test(sent.multipart[0].body));
            done();
        });
    });

    it('carries a SOAP 1.2 action given in the Content-Type header', function(done) {
        send('1.2', {
            'Content-Type': 'application/soap+xml; charset=utf-8; action="urn:t/Upload"'
        }, function(err, sent) {
            if (err) return done(err);
            assert.equal(sent.multipart[0]['Content-Type'],
                'application/xop+xml; charset=UTF-8; ' +
                'type="application/soap+xml; action=\\"urn:t/Upload\\""');
            done();
        });
    });
});
